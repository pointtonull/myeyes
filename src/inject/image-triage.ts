import {bandsClipPath, bandsFillBox, contentSize, cropSample, findWhiteBands, treatmentWithoutBands} from '../utils/image-bands';
import type {WhiteBands} from '../utils/image-bands';
import {IMAGE_ATTR, imageStats, isPhotoFormat, isSVG, shouldDimWhilePending, sizeSVG, triageCSS, triageImage} from '../utils/image-triage';
import type {ImageTreatment} from '../utils/image-triage';

import {withTimeout} from '../utils/timeout';

import {bgFetch} from './dynamic-theme/network';
import {logWarn} from './utils/log';

/**
 * MyEyes! image triage — the DOM shell around utils/image-triage.ts.
 *
 * Watches <img> elements, samples each image's pixels (drawn directly when
 * same-origin / data: / blob:, else fetched through the background like the
 * dynamic theme's own image analysis, so CORS doesn't matter), and marks the
 * element with its verdict; one stylesheet turns verdicts into filters.
 * Verdicts are cached per URL for the page's lifetime, so a repeated image is
 * treated instantly; large images are dimmed while pending.
 *
 * "pending" is a promise of a verdict, so every way out of it clears the mark: a
 * verdict, an image over the cap (it gets none), a load that fails, an analysis
 * that does not answer in time. Only an image that is still loading stays pending.
 *
 * White bands (adr/0021): a site that pads its photos with white to one shape (vivastreet) gets them
 * clipped away (`clip-path`, so the page's own dark shows through, under both engines), and the photo
 * that is left is judged on its own. The clip is the image's own, so it goes wherever the mark goes.
 */

const SAMPLE_SIDE = 64;
/** The sample the edges of white bands are measured on, once the small one has hinted at them (1 px is 0.4% of a side). */
const BANDS_SAMPLE_SIDE = 256;
/** An SVG is drawn this big before it is sampled down to SAMPLE_SIDE (4 x: edges keep their share of antialiased pixels, as in a raster logo). */
const SVG_RASTER_SIDE = SAMPLE_SIDE * 4;
const MAX_CONCURRENT = 2;
const MAX_IMAGES_PER_PAGE = 300;
/**
 * How long one analysis (fetch, decode, sample) may take before it counts as failed. The background's own fetch
 * has no timeout, so a lost answer would hold one of the MAX_CONCURRENT slots, and keep its images pending, for
 * good. A guess, not a measurement: well over what a photo takes on a slow link, short enough to free the slot.
 */
const ANALYSIS_TIMEOUT_MS = 20_000;
const STYLE_CLASS = 'darkreader darkreader--myeyes-images';

let active = false;
let engine: 'dynamic' | 'filter' = 'dynamic';
let style: HTMLStyleElement | null = null;
let observer: MutationObserver | null = null;
let analysed = 0;
let running = 0;
const queue: string[] = [];

/** What is known of an image file: its verdict as a whole, and what it is once its white bands are off (when it has some). */
interface Verdict {
    treatment: ImageTreatment;
    bands?: {insets: WhiteBands; treatment: ImageTreatment};
}

const verdicts = new Map<string, Verdict>();
const pending = new Map<string, Set<HTMLImageElement>>();
/** The clip-path each image has from us, to tell it from one the page set, and to take off only ours. */
const clips = new WeakMap<HTMLImageElement, string>();
/** Clipped images whose box may change shape (any fit but `fill`): the clip is checked again when it does. */
let reshaped: ResizeObserver | null = null;

function urlOf(img: HTMLImageElement): string {
    return img.currentSrc || img.src || '';
}

function renderedSize(img: HTMLImageElement) {
    const rect = img.getBoundingClientRect();
    return {
        width: Math.max(rect.width, img.width || 0) || img.naturalWidth,
        height: Math.max(rect.height, img.height || 0) || img.naturalHeight,
    };
}

function mark(img: HTMLImageElement, value: ImageTreatment | 'pending') {
    if (value === 'none') {
        img.removeAttribute(IMAGE_ATTR);
    } else if (img.getAttribute(IMAGE_ATTR) !== value) {
        img.setAttribute(IMAGE_ATTR, value);
    }
}

/** Hides (or, with '', shows again) what this put on the element's `clip-path`; false when `clip` could not be put there. */
function setClip(img: HTMLImageElement, clip: string): boolean {
    const ours = clips.get(img);
    if (!clip) {
        if (ours !== undefined) {
            if (img.style.getPropertyValue('clip-path') === ours) {
                img.style.removeProperty('clip-path');
            }
            clips.delete(img);
        }
        return true;
    }
    if (ours === clip) {
        return true;
    }
    // a clip the page put on the photo is its own design (a shape, a mask): leave it
    if (ours === undefined && getComputedStyle(img).clipPath !== 'none') {
        return false;
    }
    img.style.setProperty('clip-path', clip, 'important');
    clips.set(img, clip);
    return true;
}

/** The pixels a CSS length (`12.5px`) is; 0 for anything else. */
function px(value: string): number {
    return parseFloat(value) || 0;
}

/**
 * Whether the shares of the image file's bands are also the shares of this element: the picture is drawn in its
 * content box, stretched (`fill`) or at the box's own proportions (utils/image-bands `bandsFillBox`).
 */
function bandsFit(img: HTMLImageElement): boolean {
    const cs = getComputedStyle(img);
    const rect = img.getBoundingClientRect();
    const box = {
        width: rect.width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth),
        height: rect.height - px(cs.paddingTop) - px(cs.paddingBottom) - px(cs.borderTopWidth) - px(cs.borderBottomWidth),
    };
    return bandsFillBox(box, {width: img.naturalWidth, height: img.naturalHeight}, cs.objectFit);
}

function watchShape(img: HTMLImageElement, on: boolean) {
    if (on) {
        reshaped ??= new ResizeObserver((entries) => entries.forEach((entry) => entry.target instanceof HTMLImageElement && consider(entry.target)));
        reshaped.observe(img);
    } else {
        reshaped?.unobserve(img);
    }
}

/** Puts the verdict on an element: its treatment, and, when the white bands can be hidden on it, theirs. */
function apply(img: HTMLImageElement, verdict: Verdict) {
    const {bands} = verdict;
    // the photo's own treatment goes with the clip: with bands that stay visible (the page clips the photo itself)
    // the white is still on show, so the whole file's treatment stands
    const hidden = Boolean(bands) && bandsFit(img) && setClip(img, bandsClipPath(bands!.insets));
    mark(img, hidden ? bands!.treatment : verdict.treatment);
    if (!hidden) {
        setClip(img, '');
    }
    // a box that is not stretched to the image can change shape (a responsive grid): look again then
    watchShape(img, Boolean(bands) && getComputedStyle(img).objectFit !== 'fill');
}

/** Takes off everything this has put on an element. */
function unmark(img: HTMLImageElement) {
    mark(img, 'none');
    setClip(img, '');
    watchShape(img, false);
}

function dataURLToBlob(dataURL: string): Blob | null {
    const comma = dataURL.indexOf(',');
    const header = dataURL.slice(5, comma);
    if (comma < 0 || !header.includes(';base64')) {
        return null;
    }
    const type = header.split(';')[0];
    const chars = atob(dataURL.slice(comma + 1));
    const bytes = new Uint8Array(chars.length);
    for (let i = 0; i < chars.length; i++) {
        bytes[i] = chars.charCodeAt(i);
    }
    return new Blob([bytes], {type});
}

interface Sample {
    data: Uint8ClampedArray;
    width: number;
}

/** An image file, decoded and ready to be drawn at any size. */
interface Source {
    image: CanvasImageSource;
    width: number;
    height: number;
    /** MIME type when the bytes were fetched (else judged from the URL). */
    mime: string;
}

/** An SVG fetched through the background, as an image element (an SVG blob can't become a bitmap). */
async function loadSVG(blob: Blob, dataURL: string): Promise<HTMLImageElement | null> {
    const text = await blob.text();
    const sized = sizeSVG(text);
    if (!sized) {
        return null;
    }
    let src = dataURL;
    if (sized.text !== text) {
        // the viewBox-only SVG, given a size: back to base64 (UTF-8 bytes), as the fetched ones are
        let binary = '';
        new TextEncoder().encode(sized.text).forEach((byte) => binary += String.fromCharCode(byte));
        src = `data:image/svg+xml;base64,${btoa(binary)}`;
    }
    return new Promise((resolve, reject) => {
        const svg = new Image();
        svg.crossOrigin = 'anonymous'; // else Firefox taints the canvas this is drawn on (getImageData: SecurityError)
        svg.onload = () => resolve(svg);
        svg.onerror = () => reject(new Error('Unable to load the SVG'));
        svg.src = src;
    });
}

/** A vector is drawn at the size it is asked for: draw it big, so the sample is taken from pixels, not from a 64 px drawing. */
function rasterizeSVG(source: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
    const k = SVG_RASTER_SIDE / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
}

/** The image file, decoded, or null when it can't be read (errors, an SVG with no size…). */
async function loadSource(url: string, img: HTMLImageElement): Promise<Source | null> {
    let image: CanvasImageSource | null = null;
    let mime = '';
    let svg = false;
    const local = url.startsWith('data:') || url.startsWith('blob:') || new URL(url, location.href).origin === location.origin;
    if (local && img.complete && img.naturalWidth > 0) {
        image = img;
        svg = isSVG(url);
    } else {
        const dataURL = await bgFetch({url, responseType: 'data-url', origin: location.origin});
        const blob = dataURLToBlob(dataURL);
        if (!blob) {
            return null;
        }
        mime = blob.type;
        svg = isSVG(url, mime);
        image = svg ? await loadSVG(blob, dataURL) : await createImageBitmap(blob);
        if (!image) {
            return null;
        }
    }
    let width = (image as any).naturalWidth || (image as any).width;
    let height = (image as any).naturalHeight || (image as any).height;
    if (!width || !height) {
        return null;
    }
    if (svg) {
        image = rasterizeSVG(image, width, height);
        width = (image as HTMLCanvasElement).width;
        height = (image as HTMLCanvasElement).height;
    }
    return {image, width, height, mime};
}

/** An RGBA sample of the image, at most `side` pixels on its longer side. */
function drawSample(source: Source, side: number): Sample {
    const k = Math.min(1, side / Math.max(source.width, source.height));
    const cw = Math.max(1, Math.round(source.width * k));
    const ch = Math.max(1, Math.round(source.height * k));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', {willReadFrequently: true})!;
    // nearest-neighbour: smoothing would blur the edges of graphics into many colours, and
    // the flatness stat (utils/image-triage) tells graphics from photos by exactly-equal pixels
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source.image, 0, 0, cw, ch);
    return {data: ctx.getImageData(0, 0, cw, ch).data, width: cw};
}

/**
 * The verdict of an image file, `size` being how big it is shown. The small sample is judged first. When its
 * edges hint at white bands (adr/0021), they are measured on a bigger one, and what they leave is judged as
 * an image of its own.
 */
function judge(source: Source, url: string, size: {width: number; height: number}): Verdict {
    const options = {photoFormat: isPhotoFormat(url, source.mime)};
    const small = drawSample(source, SAMPLE_SIDE);
    const treatment = triageImage(imageStats(small.data, small.width), size, options).treatment;
    // an inverted image has its white darkened with the rest: nothing to hide
    if (treatment === 'invert' || !findWhiteBands(small.data, small.width)) {
        return {treatment};
    }
    const big = drawSample(source, BANDS_SAMPLE_SIDE);
    const insets = findWhiteBands(big.data, big.width);
    if (!insets) {
        return {treatment};
    }
    const content = cropSample(big.data, big.width, insets, SAMPLE_SIDE);
    const stats = imageStats(content.data, content.width);
    const inner = treatmentWithoutBands(treatment, triageImage(stats, contentSize(size, insets), options).treatment, stats.borderNearWhite);
    return inner ? {treatment, bands: {insets, treatment: inner}} : {treatment};
}

async function analyse(url: string) {
    const imgs = pending.get(url);
    const first = imgs && [...imgs][0];
    let verdict: Verdict = {treatment: 'none'};
    if (first) {
        try {
            verdict = await withTimeout(
                (async () => {
                    const source = await loadSource(url, first);
                    return source ? judge(source, url, renderedSize(first)) : verdict;
                })(),
                ANALYSIS_TIMEOUT_MS,
                'The analysis did not finish in time',
            );
        } catch (err) {
            logWarn(`Image triage skipped ${url.slice(0, 80)}: ${String(err)}`);
        }
    }
    verdicts.set(url, verdict);
    pending.delete(url);
    if (active) {
        imgs?.forEach((img) => urlOf(img) === url && apply(img, verdict));
    }
}

function pump() {
    while (active && running < MAX_CONCURRENT && queue.length) {
        const url = queue.shift()!;
        running++;
        analyse(url).finally(() => {
            running--;
            pump();
        });
    }
}

function consider(img: HTMLImageElement) {
    if (!active) {
        return;
    }
    const url = urlOf(img);
    if (!url) {
        return;
    }
    const known = verdicts.get(url);
    if (known) {
        apply(img, known);
        return;
    }
    if (analysed >= MAX_IMAGES_PER_PAGE && !pending.has(url)) {
        // no verdict will come, so no "pending" either (one set before it loaded, this call being its `load`)
        unmark(img);
        return;
    }
    // dim a large image already while it loads (they paint progressively) and while it's analysed
    if (engine === 'dynamic' && shouldDimWhilePending(renderedSize(img))) {
        mark(img, 'pending');
    }
    if (!img.complete) {
        return; // the capturing `load` listener comes back here
    }
    if (img.naturalWidth === 0 && !isSVG(url)) {
        unmark(img); // broken image (an SVG with only a viewBox reads 0 too: analysed, sized from it)
        return;
    }
    const waiting = pending.get(url);
    if (waiting) {
        waiting.add(img);
        return;
    }
    analysed++;
    pending.set(url, new Set([img]));
    queue.push(url);
    pump();
}

function scan(root: ParentNode) {
    root.querySelectorAll('img').forEach(consider);
}

function onLoad(e: Event) {
    if (e.target instanceof HTMLImageElement) {
        consider(e.target);
    }
}

/** A load that failed never fires `load`, so a mark set while it loaded ("pending") would stay: there is nothing to treat. */
function onError(e: Event) {
    if (e.target instanceof HTMLImageElement) {
        unmark(e.target);
    }
}

function onMutations(records: MutationRecord[]) {
    for (const record of records) {
        if (record.type === 'attributes') {
            const img = record.target as HTMLImageElement;
            unmark(img); // another file: its mark and its clip were the old one's
            consider(img);
            continue;
        }
        // the dynamic theme's teardown sweeps every .darkreader node, ours included: while
        // triage is on, put the sheet back (else dimmed photos would show at full brightness)
        if (active && style && !style.isConnected && [...record.removedNodes].includes(style)) {
            ensureStyle();
        }
        record.addedNodes.forEach((node) => {
            if (node instanceof HTMLImageElement) {
                consider(node);
            } else if (node instanceof Element) {
                scan(node);
            }
        });
    }
}

function ensureStyle() {
    if (!style) {
        style = document.createElement('style');
        style.className = STYLE_CLASS;
        style.media = 'screen';
    }
    const css = triageCSS(engine);
    if (style.textContent !== css) {
        style.textContent = css;
    }
    if (!style.isConnected) {
        (document.head || document.documentElement).append(style);
    }
}

/** Start (or switch engine for) image triage on this document. */
export function runImageTriage(mode: 'dynamic' | 'filter'): void {
    const engineChanged = mode !== engine;
    engine = mode;
    ensureStyle();
    if (active && !engineChanged) {
        return;
    }
    active = true;
    if (!observer) {
        observer = new MutationObserver(onMutations);
        observer.observe(document, {childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset']});
        document.addEventListener('load', onLoad, true);
        document.addEventListener('error', onError, true);
    }
    if (engineChanged) {
        // "pending" has no meaning under filter engines
        document.querySelectorAll(`img[${IMAGE_ATTR}="pending"]`).forEach((img) => img.removeAttribute(IMAGE_ATTR));
    }
    scan(document);
}

/** Stop and undo everything (theme off, site disabled, page already dark). */
export function stopImageTriage(): void {
    active = false;
    queue.length = 0;
    pending.clear();
    observer?.disconnect();
    observer = null;
    document.removeEventListener('load', onLoad, true);
    document.removeEventListener('error', onError, true);
    style?.remove();
    reshaped?.disconnect();
    reshaped = null;
    // an image clipped but left unmarked (a white image whose content needs no treatment) has no mark: sweep the clip too
    document.querySelectorAll<HTMLImageElement>('img').forEach((img) => (img.hasAttribute(IMAGE_ATTR) || clips.has(img)) && unmark(img));
}
