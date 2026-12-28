/**
 * MyEyes! white bands — pure, no browser APIs
 * (tests: tests/unit/utils/image-bands.tests.ts; DOM shell: src/inject/image-triage.ts; adr/0021).
 *
 * A site that shows photos in boxes of one shape pads them with white: a portrait is given white columns on
 * both sides (vivastreet does it to every photo, to 872×768), a wide shot white rows. Under a dark theme those
 * bands are the brightest thing on the page, and they are not part of the photo. This finds them in the same
 * small RGBA sample the triage reads, so the shell can hide them (`clip-path`, the page's own dark shows
 * through) and judge the photo that is left on its own, instead of dimming all of it for the sake of its padding.
 *
 * A band is a run of whole columns (or rows), counted from an edge, that are paper-white from end to end. The
 * edge alone says nothing about padding: a white studio sheet round a product is white on all four sides. What
 * tells padding from a backdrop is that the photo fills the box along one axis: the bands lie on one axis, and
 * the other axis has (almost) none. A floating product has them on both and is left to adr/0016 and adr/0018.
 */

/** Edge bands of an image, each as a share of its side (0..1): `left` and `right` of the width, `top` and `bottom` of the height. */
export interface WhiteBands {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The smallest channel of a pixel that is still paper-white: the white of a padding, JPEG noise included (a flat 255 is 254-255 after encoding). */
const PAPER_MIN_CHANNEL = 240;
/** A column or row is paper when at most this share of its pixels are not (a stray pixel of a 256 px sample). */
const MAX_NON_PAPER = 0.01;
/**
 * The bands of the padded axis must add up to this share of it, else there is nothing worth hiding: the white
 * edge a product shot on white has (6.5% or less in the corpus, over 118 images) is its backdrop, not padding. The
 * padded photos of 66 vivastreet ads have 8.9% at least (adr/0021).
 */
const MIN_PADDED_AXIS = 0.08;
/**
 * ...and the other axis may have this much at most (the white a photo has along its own edge: the padded
 * photos have 0-6% there, adr/0021). More means the white is a backdrop all round, not padding.
 */
const MAX_OTHER_AXIS = 0.08;
/** What must be left of each side once the bands are taken off, so a nearly blank image is not reduced to a sliver. */
const MIN_CONTENT = 0.25;

/** The least side, in sample pixels, of a sample the bands are looked for in. */
const MIN_SAMPLE_SIDE = 16;

function isPaper(data: Uint8ClampedArray | Uint8Array, p: number): boolean {
    return data[p + 3] >= 128 && data[p] >= PAPER_MIN_CHANNEL && data[p + 1] >= PAPER_MIN_CHANNEL && data[p + 2] >= PAPER_MIN_CHANNEL;
}

/** How many leading entries of `bad` are paper lines (at most `limit` not-paper pixels), stopping at the first that is not. */
function leadingRun(bad: Int32Array, limit: number, reverse: boolean): number {
    let n = 0;
    for (let i = 0; i < bad.length; i++) {
        if (bad[reverse ? bad.length - 1 - i : i] > limit) {
            break;
        }
        n++;
    }
    return n;
}

/**
 * The white bands along the edges of an RGBA sample `width` pixels wide, or null when it has no padding: none
 * worth hiding, or white on both axes (a backdrop), or so much white that nothing would be left.
 */
export function findWhiteBands(data: Uint8ClampedArray | Uint8Array, width: number): WhiteBands | null {
    const total = Math.floor(data.length / 4);
    const height = width > 0 ? Math.floor(total / width) : 0;
    if (width < MIN_SAMPLE_SIDE || height < MIN_SAMPLE_SIDE) {
        return null;
    }
    const badInColumn = new Int32Array(width);
    const badInRow = new Int32Array(height);
    for (let y = 0, p = 0; y < height; y++) {
        for (let x = 0; x < width; x++, p += 4) {
            if (!isPaper(data, p)) {
                badInColumn[x]++;
                badInRow[y]++;
            }
        }
    }
    const columnLimit = Math.floor(height * MAX_NON_PAPER);
    const rowLimit = Math.floor(width * MAX_NON_PAPER);
    const left = leadingRun(badInColumn, columnLimit, false);
    const right = leadingRun(badInColumn, columnLimit, true);
    const top = leadingRun(badInRow, rowLimit, false);
    const bottom = leadingRun(badInRow, rowLimit, true);
    const sides = (left + right) / width;
    const lines = (top + bottom) / height;
    if (Math.max(sides, lines) < MIN_PADDED_AXIS || Math.min(sides, lines) > MAX_OTHER_AXIS) {
        return null;
    }
    if (1 - sides < MIN_CONTENT || 1 - lines < MIN_CONTENT) {
        return null;
    }
    return {left: left / width, top: top / height, right: right / width, bottom: bottom / height};
}

/**
 * The sample of what is left once the bands are taken off, at most `maxSide` pixels on its longer side, picked
 * from `data` without smoothing (the triage reads flat runs of exactly equal colours, adr/0003). `bands` are the
 * ones found in this same sample.
 */
export function cropSample(
    data: Uint8ClampedArray | Uint8Array,
    width: number,
    bands: WhiteBands,
    maxSide: number,
): {data: Uint8ClampedArray; width: number; height: number} {
    const height = Math.floor(data.length / 4 / width);
    const x0 = Math.round(bands.left * width);
    const x1 = width - Math.round(bands.right * width);
    const y0 = Math.round(bands.top * height);
    const y1 = height - Math.round(bands.bottom * height);
    const cw = Math.max(1, x1 - x0);
    const ch = Math.max(1, y1 - y0);
    const k = Math.min(1, maxSide / Math.max(cw, ch));
    const ow = Math.max(1, Math.round(cw * k));
    const oh = Math.max(1, Math.round(ch * k));
    const out = new Uint8ClampedArray(ow * oh * 4);
    for (let j = 0; j < oh; j++) {
        const sy = y0 + Math.min(ch - 1, Math.floor(((j + 0.5) * ch) / oh));
        for (let i = 0; i < ow; i++) {
            const sx = x0 + Math.min(cw - 1, Math.floor(((i + 0.5) * cw) / ow));
            const from = (sy * width + sx) * 4;
            const to = (j * ow + i) * 4;
            out[to] = data[from];
            out[to + 1] = data[from + 1];
            out[to + 2] = data[from + 2];
            out[to + 3] = data[from + 3];
        }
    }
    return {data: out, width: ow, height: oh};
}

/** The size of what is left of a box once its bands are off (CSS px), for the triage's "too small" test. */
export function contentSize(size: {width: number; height: number}, bands: WhiteBands): {width: number; height: number} {
    return {width: size.width * (1 - bands.left - bands.right), height: size.height * (1 - bands.top - bands.bottom)};
}

/** The `clip-path` that shows only what the bands leave, as shares of the image's own box. */
export function bandsClipPath(bands: WhiteBands): string {
    const pct = (share: number) => `${Number((share * 100).toFixed(3))}%`;
    return `inset(${pct(bands.top)} ${pct(bands.right)} ${pct(bands.bottom)} ${pct(bands.left)})`;
}

/** How far the box's aspect ratio may be from the image's before the shares of the image no longer map onto the box (CSS px rounding, a 466×411 box for a 466×410 file). */
const ASPECT_TOLERANCE = 0.03;

/**
 * Whether the shares of an image's bands are also the shares of its box: `object-fit: fill` stretches the image to the
 * box, and any other fit draws it at the box's own proportions when the two aspect ratios agree. When they do not
 * (a square box that letterboxes a 872×768 file, a `cover` crop), the bands are somewhere else in the box, and it
 * changes with the box, so they are left alone.
 */
export function bandsFillBox(box: {width: number; height: number}, natural: {width: number; height: number}, objectFit: string): boolean {
    if (objectFit === 'fill') {
        return true;
    }
    if (!(box.width > 0 && box.height > 0 && natural.width > 0 && natural.height > 0)) {
        return false;
    }
    return Math.abs(box.width / box.height / (natural.width / natural.height) - 1) <= ASPECT_TOLERANCE;
}
