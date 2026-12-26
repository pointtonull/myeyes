/**
 * MyEyes! image triage — pure, no browser APIs
 * (tests: tests/unit/utils/image-triage.tests.ts; DOM shell:
 * src/inject/image-triage.ts).
 *
 * Under a dark theme, images are what stays bright: the engine never touches
 * <img>. Triage decides per image, from a small sample of its pixels.
 * Inverting is reserved for what is confidently NOT a photo (an inverted photo
 * is a negative); everything bright that is not that gets dimmed instead:
 *
 * - flat graphic (mostly near-white, made of exactly-equal colour runs in a few
 *   dozen exact colours: charts, plots, screenshots of documents, math, logos on
 *   white) → invert, so it sits dark like the page. Never for JPEGs, never for
 *   a photo on a white background (a product shot looks flat in a palette count;
 *   it is not flat pixel by pixel, and has the many shades of its lighting);
 * - dark line art on a transparent background (black logos, formulas, icons) →
 *   invert too, or it vanishes into the dark page. That includes a lockup: dark
 *   lettering next to a coloured mark (Gmail's header logo), antialiased and so
 *   less flat than a vector logo, but far flatter than a shaded cut-out;
 * - mostly white (a product shot on white, a page-like image) → "glare":
 *   dimmed hard, because dimmed white is still the brightest thing on the page
 *   (strengths: GLARE_BRIGHTNESS, DIM_BRIGHTNESS);
 * - bright → "dim", gentler. "Bright" is the light the whole box paints, not the mean of the opaque
 *   pixels: a pale object cut out on transparency (a matchstick, 10% of its box) is mostly the dark
 *   page showing through, no brighter than the page's own text, and is left alone (adr/0017);
 * - a subject on a white backdrop (most of the sample's outer ring is near white, though the whole is not
 *   mostly white: dark and not even bright, or bright and so "dim" otherwise) → "glare" too: the backdrop is
 *   the brightest thing on the page and has to land at the grey of its neighbours' (adr/0016, adr/0018).
 *   Only an image that fills its box: an object cut out on transparency has no backdrop;
 * - everything else → leave alone.
 *
 * Dimmed images are shown as they are while the pointer rests on them or
 * keyboard focus lands on them (inject/hover-reveal).
 *
 * The verdict is a value of the IMAGE_ATTR attribute; one stylesheet per
 * engine (triageCSS) turns values into filters. "pending" dims a large image
 * while it is analysed, so it never shows at full brightness first.
 */

export const IMAGE_ATTR = 'data-myeyes-image';

export type ImageTreatment = 'invert' | 'dim' | 'glare' | 'none';
export type ImageReason = 'diagram' | 'dark-on-transparent' | 'mostly-white' | 'white-backdrop' | 'bright' | 'light-cut-out' | 'ok' | 'too-small' | 'empty';

export interface ImageStats {
    /** Share of pixels that are opaque enough to count (alpha ≥ 0.5). */
    opaque: number;
    /** Share of pixels that are (nearly) transparent (alpha < 0.1). */
    transparent: number;
    /** Mean linear luminance of the opaque pixels, 0..1. */
    meanY: number;
    /** Share of opaque pixels that are near white (Y > 0.8, ≈ L* 92). */
    nearWhite: number;
    /** Share of opaque pixels that are dark (Y < 0.11, ≈ L* 40). */
    dark: number;
    /** Share of opaque pixels in the 8 most common colours (4 bits/channel): ~1 for flat graphics, low for photos. */
    paletteTop8: number;
    /**
     * Share of neighbouring opaque pixel pairs (right and below) with exactly the same
     * colour: ~0.9 for charts, logos and screenshots, ≤ ~0.5 for photos, whatever their
     * background. Only meaningful for a sample drawn without smoothing (it would blur
     * the edges of graphics and understate this).
     */
    flatness: number;
    /**
     * Share of opaque pixels in the 64 most common EXACT colours (8 bits/channel): a chart or a
     * document has a few dozen, a product shot on white has as many shades as its lighting made
     * (paletteTop8 cannot see them: its 4-bit buckets swallow the shading). Held to ≥ 0.86 by
     * the diagram rule; see MIN_DIAGRAM_EXACT_TOP64.
     */
    exactTop64: number;
    /**
     * Share of the opaque pixels on the sample's outer ring (first and last row and column) that are near white
     * (Y > 0.8): about 1 for a product shot on a white backdrop, whatever the product, 0-0.3 for a photo, a book
     * cover or a dark screenshot, which can have just as much white inside. See MIN_BACKDROP_BORDER.
     */
    borderNearWhite: number;
}

export interface Triage {
    treatment: ImageTreatment;
    reason: ImageReason;
}

const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
    const c = i / 255;
    SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/**
 * Stats of an RGBA sample (ImageData.data of a small downscaled draw, `width` pixels wide).
 *
 * Runs once per image, in every frame, so the pixel loop allocates nothing: the colour
 * histogram is a typed array (a Map update and a two-element array literal per pixel made
 * it 2.5-8× slower in Firefox; adr/0002) and the column is counted, not divided out.
 * The exact colours (exactTop64) are packed into one typed array and sorted afterwards, for
 * the same reason.
 */
export function imageStats(data: Uint8ClampedArray | Uint8Array, width: number): ImageStats {
    const length = data.length;
    const total = length / 4;
    const rowBytes = width * 4;
    const pairing = width > 0;
    let pairs = 0;
    let same = 0;
    let opaque = 0;
    let transparent = 0;
    let sumY = 0;
    let nearWhite = 0;
    let dark = 0;
    // 4 bits per channel; the colours seen are listed, so finding the top 8 sorts them, not all 4096 buckets
    const buckets = new Int32Array(4096);
    const seen = new Uint16Array(Math.min(Math.ceil(total), 4096));
    let seenCount = 0;
    // every opaque pixel's exact colour, for exactTop64
    const exact = new Int32Array(Math.ceil(total));
    for (let p = 0, col = 0; p < length; p += 4, col = col + 1 === width ? 0 : col + 1) {
        const a = data[p + 3];
        if (a < 26) {
            transparent++;
        }
        if (a < 128) {
            continue;
        }
        opaque++;
        const r = data[p], g = data[p + 1], b = data[p + 2];
        const y = 0.2126 * SRGB_TO_LINEAR[r] + 0.7152 * SRGB_TO_LINEAR[g] + 0.0722 * SRGB_TO_LINEAR[b];
        sumY += y;
        if (y > 0.8) {
            nearWhite++;
        } else if (y < 0.11) {
            dark++;
        }
        const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        if (buckets[key]++ === 0) {
            seen[seenCount++] = key;
        }
        exact[opaque - 1] = (r << 16) | (g << 8) | b;
        if (!pairing) {
            continue;
        }
        // the neighbours to the right and below, when they are opaque too
        const right = p + 4;
        if (col + 1 !== width && right < length && data[right + 3] >= 128) {
            pairs++;
            if (data[right] === r && data[right + 1] === g && data[right + 2] === b) {
                same++;
            }
        }
        const below = p + rowBytes;
        if (below < length && data[below + 3] >= 128) {
            pairs++;
            if (data[below] === r && data[below + 1] === g && data[below + 2] === b) {
                same++;
            }
        }
    }
    const counts = new Int32Array(seenCount);
    for (let i = 0; i < seenCount; i++) {
        counts[i] = buckets[seen[i]];
    }
    counts.sort(); // typed arrays sort numerically, ascending: the 8 most common colours are the last 8
    let top8 = 0;
    for (let i = Math.max(0, seenCount - 8); i < seenCount; i++) {
        top8 += counts[i];
    }
    return {
        opaque: total ? opaque / total : 0,
        transparent: total ? transparent / total : 0,
        meanY: opaque ? sumY / opaque : 0,
        nearWhite: opaque ? nearWhite / opaque : 0,
        dark: opaque ? dark / opaque : 0,
        paletteTop8: opaque ? top8 / opaque : 0,
        flatness: pairs ? same / pairs : 0,
        exactTop64: opaque ? topShare(exact.subarray(0, opaque), 64) / opaque : 0,
        borderNearWhite: ringNearWhite(data, width),
    };
}

/**
 * The share of opaque pixels on the outer ring of a sample `width` pixels wide (its first and last row and its
 * first and last column; the last row may be short) that are near white. Walks the ring only, a few hundred pixels.
 */
function ringNearWhite(data: Uint8ClampedArray | Uint8Array, width: number): number {
    const total = data.length / 4;
    if (!(width > 0) || !total) {
        return 0;
    }
    const lastRow = Math.floor((total - 1) / width);
    let opaque = 0;
    let white = 0;
    const visit = (pixel: number) => {
        const p = pixel * 4;
        if (data[p + 3] < 128) {
            return;
        }
        opaque++;
        if (0.2126 * SRGB_TO_LINEAR[data[p]] + 0.7152 * SRGB_TO_LINEAR[data[p + 1]] + 0.0722 * SRGB_TO_LINEAR[data[p + 2]] > 0.8) {
            white++;
        }
    };
    for (let col = 0; col < Math.min(width, total); col++) {
        visit(col);
    }
    for (let row = 1; row < lastRow; row++) {
        visit(row * width);
        if (width > 1) {
            visit(row * width + width - 1);
        }
    }
    if (lastRow > 0) {
        for (let pixel = lastRow * width; pixel < total; pixel++) {
            visit(pixel);
        }
    }
    return opaque ? white / opaque : 0;
}

/** How many of the pixels `values` lists hold one of its `top` most common values. Sorts `values` in place. */
function topShare(values: Int32Array, top: number): number {
    values.sort();
    let distinct = 1;
    for (let i = 1; i < values.length; i++) {
        if (values[i] !== values[i - 1]) {
            distinct++;
        }
    }
    const counts = new Int32Array(distinct);
    let run = 0;
    counts[0] = 1;
    for (let i = 1; i < values.length; i++) {
        if (values[i] !== values[i - 1]) {
            run++;
        }
        counts[run]++;
    }
    counts.sort();
    let share = 0;
    for (let i = Math.max(0, distinct - top); i < distinct; i++) {
        share += counts[i];
    }
    return share;
}

/** The least flatness (see ImageStats) at which an image counts as a graphic: photos stay ≤ ~0.5, charts and logos ≥ ~0.7. */
const MIN_GRAPHIC_FLATNESS = 0.6;

/** Confidently not a photo: few colours AND exactly-flat runs of them. */
export function isFlatGraphic(stats: ImageStats): boolean {
    return stats.paletteTop8 >= 0.8 && stats.flatness >= MIN_GRAPHIC_FLATNESS;
}

const JPEG_MIME = /^image\/(?:p?jpeg|jpg)\b/i;
const JPEG_EXTENSION = /\.(?:jpe?g|jfif)$/i;

const SVG_MIME = /^image\/svg\+xml\b/i;
const SVG_EXTENSION = /\.svgz?$/i;

/** Whether an image is an SVG: by MIME type when known, else by a data: header or the URL's file extension. */
export function isSVG(url: string, mime = ''): boolean {
    if (mime) {
        return SVG_MIME.test(mime);
    }
    if (url.startsWith('data:')) {
        return SVG_MIME.test(url.slice(5, 40));
    }
    try {
        return SVG_EXTENSION.test(new URL(url, 'https://x.invalid/').pathname);
    } catch {
        return false;
    }
}

export interface SizedSVG {
    /** The SVG source, with explicit width and height on its root element. */
    text: string;
    width: number;
    height: number;
}

const SVG_ROOT = /<svg\b[^>]*>/i;
const SVG_LENGTH = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(["'])\\s*([0-9.]+)(?:px)?\\s*\\1`, 'i');

/**
 * An SVG that carries only a viewBox has no size of its own: Firefox can't draw it to a canvas
 * and a cross-origin one can't be measured. Give its root element the width and height of the
 * viewBox (what dynamic-theme/image.ts does for the images it analyses). Null when it has
 * neither a pixel size nor a viewBox, or the text is no SVG.
 */
export function sizeSVG(svgText: string): SizedSVG | null {
    const root = SVG_ROOT.exec(svgText)?.[0];
    if (!root) {
        return null;
    }
    const width = parseFloat(SVG_LENGTH('width').exec(root)?.[2] ?? '');
    const height = parseFloat(SVG_LENGTH('height').exec(root)?.[2] ?? '');
    if (width > 0 && height > 0) {
        return {text: svgText, width, height};
    }
    const box = /\sviewBox\s*=\s*(["'])([^"']*)\1/i.exec(root)?.[2].trim().split(/[\s,]+/).map(parseFloat);
    if (!box || box.length !== 4 || !(box[2] > 0) || !(box[3] > 0)) {
        return null;
    }
    // whatever size the root has (100%, 5em...) goes: two width attributes would be invalid XML
    const sized = root
        .replace(/\swidth\s*=\s*(["'])[^"']*\1/i, '')
        .replace(/\sheight\s*=\s*(["'])[^"']*\1/i, '')
        .replace(/<svg\b/i, `<svg width="${box[2]}" height="${box[3]}"`);
    return {text: svgText.replace(root, () => sized), width: box[2], height: box[3]};
}

/**
 * Whether an image is stored as JPEG, a format for photographs: charts and logos are not
 * JPEGs, product shots mostly are. Judged from the MIME type when known, else from a
 * data: header or the URL's file extension.
 */
export function isPhotoFormat(url: string, mime = ''): boolean {
    if (mime) {
        return JPEG_MIME.test(mime);
    }
    if (url.startsWith('data:')) {
        return JPEG_MIME.test(url.slice(5, 40));
    }
    try {
        return JPEG_EXTENSION.test(new URL(url, 'https://x.invalid/').pathname);
    } catch {
        return false;
    }
}

/**
 * A chart, a document or a table on white has a few dozen exact colours (a 64 px sample
 * of it: 0.88 or more of its pixels in the 64 most common); a lossless product shot on pure
 * white has the shades of its lighting (0.81 for the flattest one measured, bottles on
 * white). Below this share the image is not inverted, only dimmed. It costs the odd
 * busy chart its inversion (a Wikipedia table at 0.82-0.85), which a dim survives.
 * Calibrated on 64 px samples (adr/0003); a bigger sample has more shades.
 */
const MIN_DIAGRAM_EXACT_TOP64 = 0.86;

/**
 * The same gate for the CSS background path, which samples about 1024 pixels (32×32; see
 * MAX_ANALYSIS_PIXELS_COUNT in inject/dynamic-theme/image.ts), a quarter of the 64 px sample
 * above, so the 0.86 cut does not carry over: the same lossless product shot (bottles on white)
 * reads 0.82-0.84 here, against at most 0.83 at 64 px, and charts 0.90 or more, against 0.88.
 * Over sample budgets of 784-2304 pixels the product tops out at 0.844 and the least exact chart
 * is 0.899, so the cut is the middle of that gap (adr/0003). Calibrate again if the budget changes.
 */
const MIN_BACKGROUND_EXACT_TOP64 = 0.87;

/**
 * Whether the ~1024-pixel sample of a CSS background image is confidently a chart, a document or
 * a logo (flat runs of few exact colours) and not a lossless product shot on white, which a
 * palette count and a neighbour count alone cannot tell apart. Not a JPEG test: see isPhotoFormat.
 */
export function isFlatBackgroundGraphic(stats: ImageStats): boolean {
    return isFlatGraphic(stats) && stats.exactTop64 >= MIN_BACKGROUND_EXACT_TOP64;
}

export interface TriageOptions {
    /** Rendered size (CSS px) below which only dark line art is treated (icons). */
    minSide: number;
    minDarkArtSide: number;
    /** The image is stored as a photo format (see isPhotoFormat): it is never inverted as a graphic. */
    photoFormat: boolean;
    /** The least exactTop64 of an image the diagram rule inverts; 0 for stats of a sample that is not 64 px (a full-resolution crop). */
    minExactTop64: number;
}

const DEFAULT_OPTIONS: TriageOptions = {minSide: 48, minDarkArtSide: 12, photoFormat: false, minExactTop64: MIN_DIAGRAM_EXACT_TOP64};

/**
 * A lockup (dark lettering beside a coloured mark, on transparency) has less dark than a
 * monochrome logo: Gmail's header logo is 0.45 of its opaque pixels. The lettering would
 * vanish into the dark page, so from this share of dark pixels on it is treated as dark art.
 */
const MIN_LOCKUP_DARK = 0.35;

/**
 * ...but only when nothing in it is white: inverting white parts would make them vanish
 * the same way (white lettering on a dark badge is fine as it is).
 */
const MAX_LOCKUP_WHITE = 0.05;

/**
 * Dark art on transparency that is bigger than an icon must still be line art, not a shaded
 * cut-out (a black phone, headphones, a shoe: left alone, dark on a dark page is no glare).
 * What tells them apart is flatness, not the palette (dark shading falls into the same 4-bit
 * buckets): of 9 dark device cut-outs the flattest scored 0.28 at sample sides 48-192, while
 * antialiased lettering scores 0.41-0.46 (Gmail's lockup) and other wordmarks 0.60-1.0
 * (adr/0003). Not MIN_GRAPHIC_FLATNESS: 0.6 left the lockup out at every sample size tried.
 */
const MIN_LINE_ART_FLATNESS = 0.35;

/**
 * A dark subject on a white backdrop (a black kettle on a white studio sheet) has too little white to be "mostly
 * white" (0.22-0.30 of the sample, under the 0.3 cut) and a mean too dark to be "bright" (0.28-0.36, under 0.45),
 * so it was left alone, and its backdrop shone as a white slab beside the neighbours that are dimmed. What tells it
 * from a photo or a cover with as much white inside is where the white is: all along the edge. Of 9 such product
 * shots (8 on one Amazon search page, 1 eBay thumbnail) the ring is 0.56-0.93 near white; of 81 photos, covers and
 * thumbnails left alone (BBC News, Goodreads, eBay) it is 0.00-0.42, the top one a crowd under a white sky. The cut
 * is in that gap, 0.08 above the sky photo and 0.06 below the eBay thumbnail: thin, so see adr/0016 before moving it.
 * The same cut takes a product shot that is "bright" (mean 0.45 or more, 0.46-0.68 on Amazon, ring 0.62-0.90) from
 * 60% to 40%, so its backdrop lands where its neighbours' do (adr/0018).
 */
const MIN_BACKDROP_BORDER = 0.5;

/**
 * Only an image that fills its box can have a backdrop, whether its subject is bright or dark. The ring of a
 * cut-out is its opaque pixels at the edge of the box, whatever the object is: a bright one is judged by what it
 * paints (adr/0017), not by that ring, and a dark one has no sheet round it to be dimmed (adr/0018, amended
 * 2026-12-23). The same 0.3 that sets dark art on transparency apart.
 */
const MAX_BACKDROP_TRANSPARENT = 0.3;

/**
 * The mean linear luminance of what an image paints (opaque pixels for a photo; times the opaque share
 * for a cut-out, whose transparent part shows the page) from which it is "bright" and dimmed to 60%.
 * It used to be 0.45 over the opaque pixels alone. Of the three matches on nicklevesque.com
 * (adr/0017): the pale stick scores 0.62 over its opaque pixels and 0.06 over its box, the matchbox 0.45
 * and 0.21, the burnt one 0.38 and 0.04. The page's own text is 0.79.
 */
const MIN_BRIGHT_MEAN = 0.45;

/** Decide what to do with an image from its pixel stats and rendered size (CSS px). */
export function triageImage(stats: ImageStats, size: {width: number; height: number}, options: Partial<TriageOptions> = {}): Triage {
    const {minSide, minDarkArtSide, photoFormat, minExactTop64} = {...DEFAULT_OPTIONS, ...options};
    const side = Math.min(size.width, size.height);
    if (stats.opaque < 0.02) {
        return {treatment: 'none', reason: 'empty'};
    }
    // dark strokes on transparency: invisible on a dark page unless inverted. Icon-sized ones
    // always are line art; bigger ones must be flat too (a shaded dark product cut-out is a
    // photo: leave it, dark on a dark page is not glare)
    const darkArt = stats.dark >= 0.7 || (stats.dark >= MIN_LOCKUP_DARK && stats.nearWhite < MAX_LOCKUP_WHITE);
    if (stats.transparent >= 0.3 && darkArt) {
        if (side < minDarkArtSide) {
            return {treatment: 'none', reason: 'too-small'};
        }
        return side < minSide || stats.flatness >= MIN_LINE_ART_FLATNESS ? {treatment: 'invert', reason: 'dark-on-transparent'} : {treatment: 'none', reason: 'ok'};
    }
    if (side < minSide) {
        return {treatment: 'none', reason: 'too-small'};
    }
    if (!photoFormat && stats.transparent < 0.3 && stats.nearWhite >= 0.45 && isFlatGraphic(stats) && stats.exactTop64 >= minExactTop64) {
        return {treatment: 'invert', reason: 'diagram'};
    }
    // not confidently a graphic: never invert, dim. White-dominated images hardest
    if (stats.nearWhite >= 0.3) {
        return {treatment: 'glare', reason: 'mostly-white'};
    }
    const whiteBackdrop = stats.borderNearWhite >= MIN_BACKDROP_BORDER;
    if (stats.meanY >= MIN_BRIGHT_MEAN) {
        // what an object cut out on transparency paints is its opaque share of the box (the rest is the dark
        // page): a thin pale one is left alone
        if (stats.meanY * stats.opaque < MIN_BRIGHT_MEAN) {
            return {treatment: 'none', reason: 'light-cut-out'};
        }
        // bright inside, white all round (a pale product on a studio sheet): the backdrop is the glare, so as hard
        // as the white shots beside it, not 60% (adr/0018). Not for a cut-out: its ring is only the opaque
        // pixels at its edge, and a cut-out has no backdrop (adr/0017)
        return whiteBackdrop && stats.transparent < MAX_BACKDROP_TRANSPARENT ? {treatment: 'glare', reason: 'white-backdrop'} : {treatment: 'dim', reason: 'bright'};
    }
    // dark inside, white all round: the backdrop is the glare, as hard as any white product shot. Not for a cut-out,
    // here either: its ring is the opaque pixels at the edge of the object, so the same shape flipped between
    // glare and none with the sample side (the matchbox of adr/0017, 0.446-0.450 over its opaque pixels)
    return whiteBackdrop && stats.transparent < MAX_BACKDROP_TRANSPARENT ? {treatment: 'glare', reason: 'white-backdrop'} : {treatment: 'none', reason: 'ok'};
}

// --- large light background images: a dark overlay, shown again on hover ----

/** Set (by inject/hover-reveal) on the element the pointer rests on, to show its image as it is. */
export const REVEAL_ATTR = 'data-myeyes-reveal';

/**
 * Set (by the dynamic theme's inline-style pass) on an element whose inline-style
 * `background-image` is a light photo: it has no selector to overlay, so it is marked instead.
 */
export const INLINE_OVERLAY_ATTR = 'data-myeyes-overlay';
export const INLINE_OVERLAY_SELECTOR = `[${INLINE_OVERLAY_ATTR}]`;

/**
 * How bright (% of the original) each tier of a dimmed image is. Measured in Firefox on white
 * over a #181a1b page, `brightness()` scales the sRGB channels: 60% is #999 (contrast 6.1:1 with
 * the page: still a mid-grey slab), 40% is #666 (3.04:1, WCAG's floor for a graphic that must
 * still be told from the page: dark enough to rest the eyes, not so dark it vanishes).
 * - glare (mostly white): 40%, the same as the dark overlay of CSS background images
 *   (OVERLAY_SHADOW), so a product shot looks the same whichever way the page paints it;
 * - dim (bright, not mostly white): 60%, which lands a typical bright photo (mean sRGB 180-190)
 *   at the luminance a white glare image has at 40%;
 * - pending: as dark as glare, the darkest it can turn into, so the first paint is never
 *   brighter than the final one (adr/0005).
 */
export const DIM_BRIGHTNESS = 60;
export const GLARE_BRIGHTNESS = 40;
export const PENDING_BRIGHTNESS = GLARE_BRIGHTNESS;

/**
 * An inset shadow paints over an element's background but under its content,
 * so it darkens a background image while text on top stays crisp — unlike a
 * filter, which would dim the text too. Black at (100 - GLARE_BRIGHTNESS)% alpha
 * leaves GLARE_BRIGHTNESS% of the colour: the same as a glare image.
 */
export const OVERLAY_SHADOW = `inset 0 0 0 100vmax rgba(0, 0, 0, ${(100 - GLARE_BRIGHTNESS) / 100})`;

const PSEUDO_ELEMENT_END = /(::?(?:before|after))$/i;

/** `.hero` → `.hero[data-myeyes-reveal]`; `.hero::before` → `.hero[data-myeyes-reveal]::before`. */
export function revealSelector(selector: string): string {
    const s = selector.trim();
    const m = PSEUDO_ELEMENT_END.exec(s);
    return m ? `${s.slice(0, -m[1].length)}[${REVEAL_ATTR}]${m[1]}` : `${s}[${REVEAL_ATTR}]`;
}

/** The element a selector styles (pseudo-element part dropped), to find overlay targets in the DOM. */
export function elementSelector(selector: string): string {
    return selector.trim().replace(PSEUDO_ELEMENT_END, '');
}

/**
 * Rules for the dynamic theme's large light background images (they used to be
 * hidden): overlay them, show them again while revealed, gentle transition
 * unless the user prefers reduced motion.
 */
export function overlayCSS(selectors: string[]): string {
    if (!selectors.length) {
        return '';
    }
    const list = selectors.join(', ');
    return [
        `${list} {`,
        `    box-shadow: ${OVERLAY_SHADOW} !important;`,
        '    transition: box-shadow 200ms ease !important;',
        '}',
        `${selectors.map(revealSelector).join(', ')} {`,
        '    box-shadow: none !important;',
        '}',
        '@media (prefers-reduced-motion: reduce) {',
        `    ${list} { transition: none !important; }`,
        '}',
    ].join('\n');
}

/** Decide quickly whether a not-yet-analysed image is large enough to be dimmed while pending. */
export function shouldDimWhilePending(size: {width: number; height: number}): boolean {
    return size.width * size.height >= 160 * 120;
}

/**
 * The stylesheet for an engine. Dynamic / static themes leave images alone, so
 * the filters apply directly. Filter engines invert the whole page and then
 * re-invert images back to normal: there, "invert" means skipping that
 * re-inversion (dimming is left to the engine's own image filter).
 */
export function triageCSS(engine: 'dynamic' | 'filter'): string {
    const sel = (value: string) => `img[${IMAGE_ATTR}="${value}"]`;
    if (engine === 'filter') {
        return `${sel('invert')} { filter: none !important; }\n`;
    }
    return [
        `${sel('invert')} { filter: invert(90%) hue-rotate(180deg) !important; }`,
        `${sel('dim')} { filter: brightness(${DIM_BRIGHTNESS}%) !important; }`,
        `${sel('glare')} { filter: brightness(${GLARE_BRIGHTNESS}%) !important; }`,
        `${sel('pending')} { filter: brightness(${PENDING_BRIGHTNESS}%) !important; }`,
        // a dimmed image is shown as it is while the pointer rests on it or keyboard focus
        // is on it (inject/hover-reveal); inverted diagrams are not: revealing them would flash white.
        // A pending one is revealed too: some never get a verdict (adr/0005), and dim is all they have
        `${sel('dim')}[${REVEAL_ATTR}], ${sel('glare')}[${REVEAL_ATTR}], ${sel('pending')}[${REVEAL_ATTR}] { filter: none !important; }`,
        `@media (prefers-reduced-motion: no-preference) { img[${IMAGE_ATTR}] { transition: filter 150ms ease-out; } }`,
        '',
    ].join('\n');
}
