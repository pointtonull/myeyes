import {IMAGE_ATTR, imageStats, isPhotoFormat, isSVG, shouldDimWhilePending, sizeSVG, triageCSS, triageImage} from '../utils/image-triage';
import type {ImageTreatment} from '../utils/image-triage';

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
 */

const SAMPLE_SIDE = 64;
/** An SVG is drawn this big before it is sampled down to SAMPLE_SIDE (4 x: edges keep their share of antialiased pixels, as in a raster logo). */
const SVG_RASTER_SIDE = SAMPLE_SIDE * 4;
const MAX_CONCURRENT = 2;
const MAX_IMAGES_PER_PAGE = 300;
const STYLE_CLASS = 'darkreader darkreader--myeyes-images';

let active = false;
let engine: 'dynamic' | 'filter' = 'dynamic';
let style: HTMLStyleElement | null = null;
let observer: MutationObserver | null = null;
let analysed = 0;
let running = 0;
const queue: string[] = [];
const verdicts = new Map<string, ImageTreatment>();
const pending = new Map<string, Set<HTMLImageElement>>();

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

/** A small RGBA sample of the image, or null when it can't be read (errors, an SVG with no size…). */
async function samplePixels(url: string, img: HTMLImageElement): Promise<Sample | null> {
    let source: CanvasImageSource | null = null;
    let mime = '';
    let svg = false;
    const local = url.startsWith('data:') || url.startsWith('blob:') || new URL(url, location.href).origin === location.origin;
    if (local && img.complete && img.naturalWidth > 0) {
        source = img;
        svg = isSVG(url);
    } else {
        const dataURL = await bgFetch({url, responseType: 'data-url', origin: location.origin});
        const blob = dataURLToBlob(dataURL);
        if (!blob) {
            return null;
        }
        mime = blob.type;
        svg = isSVG(url, mime);
        source = svg ? await loadSVG(blob, dataURL) : await createImageBitmap(blob);
        if (!source) {
            return null;
        }
        img.setAttribute('data-myeyes-debug', 'stage: loaded'); // TEMP-DEBUG
    }
    let w = (source as any).naturalWidth || (source as any).width;
    let h = (source as any).naturalHeight || (source as any).height;
    if (!w || !h) {
        return null;
    }
    if (svg) {
        source = rasterizeSVG(source, w, h);
        w = (source as HTMLCanvasElement).width;
        h = (source as HTMLCanvasElement).height;
        img.setAttribute('data-myeyes-debug', 'stage: rasterized'); // TEMP-DEBUG
    }
    const k = Math.min(1, SAMPLE_SIDE / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * k));
    const ch = Math.max(1, Math.round(h * k));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', {willReadFrequently: true})!;
    // nearest-neighbour: smoothing would blur the edges of graphics into many colours, and
    // the flatness stat (utils/image-triage) tells graphics from photos by exactly-equal pixels
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0, cw, ch);
    return {data: ctx.getImageData(0, 0, cw, ch).data, width: cw, mime};
}

async function analyse(url: string) {
    const imgs = pending.get(url);
    const first = imgs && [...imgs][0];
    let verdict: ImageTreatment = 'none';
    if (first) {
        try {
            const sample = await samplePixels(url, first);
            if (sample) {
                const st = imageStats(sample.data, sample.width);
                const tr = triageImage(st, renderedSize(first), {
                    photoFormat: isPhotoFormat(url, sample.mime),
                });
                verdict = tr.treatment;
                first.setAttribute('data-myeyes-debug', `${tr.reason} ${JSON.stringify(st)} w=${sample.width}`); // TEMP-DEBUG
            } else {
                first.setAttribute('data-myeyes-debug', 'null sample'); // TEMP-DEBUG
            }
        } catch (err) {
            first.setAttribute('data-myeyes-debug', `error ${String(err)} after ${first.getAttribute('data-myeyes-debug')}`); // TEMP-DEBUG
            logWarn(`Image triage skipped ${url.slice(0, 80)}: ${String(err)}`);
        }
    }
    verdicts.set(url, verdict);
    pending.delete(url);
    if (active) {
        imgs?.forEach((img) => urlOf(img) === url && mark(img, verdict));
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
        mark(img, known);
        return;
    }
    if (analysed >= MAX_IMAGES_PER_PAGE && !pending.has(url)) {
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
        img.removeAttribute(IMAGE_ATTR); // broken image (an SVG with only a viewBox reads 0 too: analysed, sized from it)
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

function onMutations(records: MutationRecord[]) {
    for (const record of records) {
        if (record.type === 'attributes') {
            const img = record.target as HTMLImageElement;
            img.removeAttribute(IMAGE_ATTR);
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
    style?.remove();
    document.querySelectorAll(`img[${IMAGE_ATTR}]`).forEach((img) => img.removeAttribute(IMAGE_ATTR));
}
