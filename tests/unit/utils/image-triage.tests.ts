import {
    DIM_BRIGHTNESS,
    GLARE_BRIGHTNESS,
    IMAGE_ATTR,
    INLINE_OVERLAY_ATTR,
    INLINE_OVERLAY_SELECTOR,
    OVERLAY_SHADOW,
    PENDING_BRIGHTNESS,
    REVEAL_ATTR,
    elementSelector,
    imageStats,
    isFlatBackgroundGraphic,
    isFlatGraphic,
    isPhotoFormat,
    isSVG,
    overlayCSS,
    revealSelector,
    shouldDimWhilePending,
    sizeSVG,
    triageCSS,
    triageImage,
} from '../../../src/utils/image-triage';
import type {ImageStats} from '../../../src/utils/image-triage';

const N = 64;
type Px = [number, number, number, number];

/** A 64×64 RGBA sample from a per-pixel function. */
function sample(fn: (x: number, y: number) => Px): Uint8ClampedArray {
    const data = new Uint8ClampedArray(N * N * 4);
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            data.set(fn(x, y), (y * N + x) * 4);
        }
    }
    return data;
}

const stats = (data: Uint8ClampedArray) => imageStats(data, N);

// deterministic pseudo-random noise
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = (amount: number) => Math.round((rand() * 2 - 1) * amount);
const clamp = (v: number) => Math.max(0, Math.min(255, v));

const BIG = {width: 300, height: 200};
const ICON = {width: 20, height: 20};
/** Gmail's header logo as rendered. */
const GMAIL_LOGO = {width: 109, height: 40};

const diagram = sample((x, y) => (x % 16 === 0 || y === 40 ? [20, 20, 20, 255] : y > 50 && x < 30 ? [70, 130, 200, 255] : [255, 255, 255, 255]));
// the same with a ramp of greys along the edges, as antialiasing leaves them
const antialiasedDiagram = sample((x, y) => {
    if (x % 16 === 0 || y === 40) {
        return [20, 20, 20, 255];
    }
    if (x % 16 === 1 || x % 16 === 15 || y === 39 || y === 41) {
        return [140, 140, 140, 255];
    }
    return y > 50 && x < 30 ? [70, 130, 200, 255] : [255, 255, 255, 255];
});
const photo = sample(() => [Math.floor(rand() * 255), Math.floor(rand() * 255), Math.floor(rand() * 255), 255]);
const brightPhoto = sample(() => [180 + Math.floor(rand() * 75), 170 + Math.floor(rand() * 85), 160 + Math.floor(rand() * 95), 255]);
// a product shot: a shaded red object on a near-white background with the noise of a lossy encoder
const productOnWhite = sample((x, y) => {
    const r2 = ((x - 32) / 24) ** 2 + ((y - 32) / 22) ** 2;
    if (r2 < 1) {
        const light = 1 - 0.55 * r2 + 0.15 * ((x - 32) / 24);
        return [clamp(Math.round(210 * light) + noise(6)), clamp(Math.round(70 * light) + noise(6)), clamp(Math.round(60 * light) + noise(6)), 255];
    }
    return [clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), 255];
});
// white mugs on a white background: a smooth gradient of near-whites, a few colours only
const whiteOnWhite = sample((x, y) => {
    const v = 236 + Math.round(((x + y) / (2 * N)) * 19) + (rand() < 0.3 ? -1 : 0);
    return [v, v, v, 255];
});
const yellowBanner = sample((x, y) => (y < 8 ? [255, 200, 0, 255] : x < 40 && y > 50 ? [40, 40, 40, 255] : [255, 210, 20, 255]));
const blackLogo = sample((x, y) => ((x - 32) ** 2 + (y - 32) ** 2 < 100 ? [10, 10, 10, 255] : [0, 0, 0, 0]));
// a shaded dark product cut out on a transparent background: dark, but not line art
const darkCutout = sample((x, y) => {
    const r2 = ((x - 32) / 26) ** 2 + ((y - 32) / 18) ** 2;
    if (r2 >= 1) {
        return [0, 0, 0, 0];
    }
    const v = clamp(Math.round(8 + 60 * (1 - r2)) + noise(3));
    return [v, v, v + 3, 255];
});
// a pale stick cut out on transparency, corner to corner (a matchstick: 8% of its box), with near-white
// tips where it meets the edge. Bright over its opaque pixels (cream), a few shades of dark page over its box
const paleStick = sample((x, y) => {
    if (Math.abs(x - y) >= 3) {
        return [0, 0, 0, 0];
    }
    return x === 0 || y === 0 || x === N - 1 || y === N - 1 ? [253, 242, 225, 255] : [227, 191, 160, 255];
});
// a mid-grey box cut out on transparency (half of the sample), edge to edge, with near-white pixels where it meets the
// left and right sides (a matchbox: a mean under the 0.45 "bright" cut over its opaque pixels, and a ring of white)
const greyBoxCutout = sample((x, y) => {
    if (y < 16 || y >= 48) {
        return [0, 0, 0, 0];
    }
    return x === 0 || x === N - 1 ? [253, 250, 245, 255] : [128, 110, 90, 255];
});
// a lossless product shot on pure white: a square of lighting shades (256 exact colours, all in one 4-bit
// bucket, flat in 2 px steps) on a flat white. The palette and flatness tests call it a graphic; it is not
const losslessProductOnWhite = sample((x, y) =>
    x >= 16 && x < 48 && y >= 16 && y < 48 ? [192 + ((x - 16) >> 1), 64 + ((y - 16) >> 1), 60, 255] : [255, 255, 255, 255]);
const darkPhoto = sample(() => [Math.floor(rand() * 60), Math.floor(rand() * 60), Math.floor(rand() * 60), 255]);
// a black kettle on a white studio sheet: a dark shaded ellipse (74% of the sample) on white, with the noise of a lossy
// encoder. Under both the "mostly white" cut (0.26 near white) and the "bright" one (mean 0.27), white all round the edge
const darkOnWhite = sample((x, y) => {
    const r2 = ((x - 32) / 31) ** 2 + ((y - 32) / 31) ** 2;
    if (r2 < 1) {
        const v = clamp(Math.round(15 + 25 * (1 - r2)) + noise(4));
        return [v, v, v + 2, 255];
    }
    return [clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), 255];
});
// as much white (25%) but inside, with dark all round: a dark photo with a bright window, a cover with a white title
const whiteInsideDark = sample((x, y) =>
    x >= 16 && x < 48 && y >= 16 && y < 48 ? [255 - Math.abs(noise(2)), 255 - Math.abs(noise(2)), 255 - Math.abs(noise(2)), 255] : [Math.floor(rand() * 40), Math.floor(rand() * 40), Math.floor(rand() * 40), 255]);
// a pale steel kettle on the same white studio sheet: a grey ellipse (74% of the sample), under the "mostly white" cut
// (0.26 near white) but over the "bright" one (mean 0.47), so it was "dim" at 60% beside neighbours at 40%
const brightOnWhite = sample((x, y) => {
    const r2 = ((x - 32) / 31) ** 2 + ((y - 32) / 31) ** 2;
    if (r2 < 1) {
        const v = clamp(Math.round(150 + 30 * (1 - r2)) + noise(4));
        return [v, v, v + 2, 255];
    }
    return [clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), 255];
});
const empty = sample(() => [0, 0, 0, 0]);
// a lockup on transparency: a red mark beside dark lettering (about half of the opaque pixels), like Gmail's header logo
const lockup = sample((x, y) => {
    if ((x - 14) ** 2 + (y - 32) ** 2 < 100) {
        return [252, 65, 61, 255];
    }
    return x >= 34 && x < 60 && y >= 16 && y < 48 && y % 8 < 3 ? [31, 31, 31, 255] : [0, 0, 0, 0];
});
// a dark ring round a red centre with a white stripe across it (about half dark, as a lockup is): inverting would hide the white
const badge = sample((x, y) => {
    const r2 = (x - 32) ** 2 + (y - 32) ** 2;
    if (r2 >= 28 ** 2) {
        return [0, 0, 0, 0];
    }
    if (x >= 20 && x < 44 && y >= 28 && y < 36) {
        return [255, 255, 255, 255];
    }
    return r2 < 20 ** 2 ? [252, 65, 61, 255] : [31, 31, 31, 255];
});

describe('image stats', () => {
    it('a diagram is mostly near-white with a flat palette', () => {
        const s = stats(diagram);
        expect(s.opaque).toBe(1);
        expect(s.nearWhite).toBeGreaterThan(0.6);
        expect(s.paletteTop8).toBe(1);
    });

    it('a photo spreads over many colours', () => {
        expect(stats(photo).paletteTop8).toBeLessThan(0.1);
    });

    it('transparency and dark strokes are measured on their own', () => {
        const s = stats(blackLogo);
        expect(s.transparent).toBeGreaterThan(0.9);
        expect(s.dark).toBe(1);
    });

    it('flatness: graphics are flat pixel by pixel, photos (white background or not) are not', () => {
        expect(stats(diagram).flatness).toBeGreaterThan(0.9);
        expect(stats(antialiasedDiagram).flatness).toBeGreaterThan(0.8);
        expect(stats(photo).flatness).toBeLessThan(0.1);
        expect(stats(productOnWhite).flatness).toBeLessThan(0.5);
        // a quantised gradient is the flattest a photo gets: still under the 0.6 graphic threshold
        expect(stats(whiteOnWhite).flatness).toBeLessThan(0.6);
    });

    it('flatness pairs neighbours inside a row and a column, never across the edge', () => {
        // 2×2: top row equal, bottom row different: pairs are (0,1) (0,2) (1,3) (2,3)
        const data = new Uint8ClampedArray([
            9, 9, 9, 255, 9, 9, 9, 255,
            1, 2, 3, 255, 4, 5, 6, 255,
        ]);
        expect(imageStats(data, 2).flatness).toBe(1 / 4);
    });

    it('flatness ignores transparent neighbours and is 0 for an empty sample', () => {
        expect(stats(blackLogo).flatness).toBe(1);
        expect(stats(empty).flatness).toBe(0);
    });

    it('exactTop64: the share of opaque pixels in the 64 most common exact colours', () => {
        // 100 colours, 10 pixels each: the top 64 hold 640 of 1000. Colours 1 apart share a 4-bit bucket
        // (palette stats merge them) but are told apart here
        const colours = new Uint8ClampedArray(1000 * 4);
        for (let i = 0; i < 1000; i++) {
            colours.set([Math.floor(i / 10), 0, 0, 255], i * 4);
        }
        expect(imageStats(colours, 40).exactTop64).toBe(0.64);
        expect(imageStats(colours, 40).paletteTop8).toBeGreaterThan(0.99);
        // transparent pixels are not part of the share
        const withHoles = new Uint8ClampedArray(2000 * 4);
        withHoles.set(colours);
        expect(imageStats(withHoles, 40).exactTop64).toBe(0.64);
        expect(stats(empty).exactTop64).toBe(0);
    });

    it('borderNearWhite: the share of the outer ring that is near white, wherever the white is', () => {
        expect(stats(darkOnWhite).borderNearWhite).toBe(1);
        expect(stats(productOnWhite).borderNearWhite).toBe(1);
        expect(stats(whiteInsideDark).borderNearWhite).toBe(0);
        expect(stats(whiteInsideDark).nearWhite).toBeCloseTo(0.25, 1); // as white as darkOnWhite, but inside
        expect(stats(photo).borderNearWhite).toBeLessThan(0.1);
        // 4×4: the ring is the 12 outer pixels, the 4 middle ones are not counted; 3 of the 12 are white
        const four = new Uint8ClampedArray(16 * 4);
        for (let i = 0; i < 16; i++) {
            four.set([i === 0 || i === 3 || i === 15 || i === 5 || i === 10 ? 255 : 0, i === 0 || i === 3 || i === 15 || i === 5 || i === 10 ? 255 : 0, i === 0 || i === 3 || i === 15 || i === 5 || i === 10 ? 255 : 0, 255], i * 4);
        }
        expect(imageStats(four, 4).borderNearWhite).toBe(3 / 12);
    });

    it('borderNearWhite ignores transparent pixels and is 0 when the ring has none that count', () => {
        expect(stats(blackLogo).borderNearWhite).toBe(0); // a transparent ring
        expect(stats(empty).borderNearWhite).toBe(0);
        expect(imageStats(new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 0]), 2).borderNearWhite).toBe(1); // 1 of 1
        expect(imageStats(new Uint8ClampedArray([255, 255, 255, 255]), 0).borderNearWhite).toBe(0); // no width, no ring
    });

    it('exactTop64 is 1 for a chart on white and low for a shaded product on white, however flat', () => {
        expect(stats(diagram).exactTop64).toBe(1);
        expect(stats(antialiasedDiagram).exactTop64).toBe(1);
        expect(stats(photo).exactTop64).toBeLessThan(0.1);
        expect(stats(productOnWhite).exactTop64).toBeLessThan(0.86);
        // white (3072 pixels) is one of the 64 colours, and 63 of the 256 shades, 4 pixels each, fill the rest
        expect(stats(losslessProductOnWhite).exactTop64).toBe((3072 + 63 * 4) / 4096);
    });
});

/**
 * The implementation imageStats had before its per-pixel Map update and array literal were
 * dropped (adr/0002), verbatim, plus exactTop64 computed the plain way (a Map of exact
 * colours): the rewrite must return exactly what this returns.
 */
function referenceImageStats(data: Uint8ClampedArray | Uint8Array, width: number): ImageStats {
    const srgbToLinear = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        const c = i / 255;
        srgbToLinear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }
    const total = data.length / 4;
    const rowBytes = width * 4;
    let pairs = 0, same = 0, opaque = 0, transparent = 0, sumY = 0, nearWhite = 0, dark = 0;
    let ringOpaque = 0, ringWhite = 0;
    const lastRow = width > 0 && total ? Math.floor((total - 1) / width) : 0;
    const buckets = new Map<number, number>();
    const exact = new Map<number, number>();
    for (let p = 0; p < data.length; p += 4) {
        const a = data[p + 3];
        if (a < 26) {
            transparent++;
        }
        if (a < 128) {
            continue;
        }
        opaque++;
        const r = data[p], g = data[p + 1], b = data[p + 2];
        const y = 0.2126 * srgbToLinear[r] + 0.7152 * srgbToLinear[g] + 0.0722 * srgbToLinear[b];
        sumY += y;
        if (y > 0.8) {
            nearWhite++;
        } else if (y < 0.11) {
            dark++;
        }
        // the outer ring: every pixel of the first and last row, the first and last of each row between
        const index = p / 4;
        const col = width > 0 ? index % width : 0;
        const row = width > 0 ? Math.floor(index / width) : 0;
        if (width > 0 && (row === 0 || row === lastRow || col === 0 || col === width - 1)) {
            ringOpaque++;
            if (y > 0.8) {
                ringWhite++;
            }
        }
        const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        buckets.set(key, (buckets.get(key) || 0) + 1);
        const colour = r * 65536 + g * 256 + b;
        exact.set(colour, (exact.get(colour) || 0) + 1);
        const hasRight = width > 0 && (p / 4 + 1) % width !== 0;
        for (const q of [hasRight ? p + 4 : -1, width > 0 ? p + rowBytes : -1]) {
            if (q < 0 || q >= data.length || data[q + 3] < 128) {
                continue;
            }
            pairs++;
            if (data[q] === r && data[q + 1] === g && data[q + 2] === b) {
                same++;
            }
        }
    }
    const top8 = [...buckets.values()].sort((x, y) => y - x).slice(0, 8).reduce((s, n) => s + n, 0);
    const top64 = [...exact.values()].sort((x, y) => y - x).slice(0, 64).reduce((s, n) => s + n, 0);
    return {
        opaque: total ? opaque / total : 0,
        transparent: total ? transparent / total : 0,
        meanY: opaque ? sumY / opaque : 0,
        nearWhite: opaque ? nearWhite / opaque : 0,
        dark: opaque ? dark / opaque : 0,
        paletteTop8: opaque ? top8 / opaque : 0,
        flatness: pairs ? same / pairs : 0,
        exactTop64: opaque ? top64 / opaque : 0,
        borderNearWhite: ringOpaque ? ringWhite / ringOpaque : 0,
    };
}

describe('imageStats rewrite returns the stats of the original implementation', () => {
    /** Random RGBA with a few colours (flat runs), partial alpha around the 26 / 128 cut-offs, or full noise. */
    function buffer(pixels: number, kind: 'noise' | 'few-colours' | 'alpha-edges' | 'many-colours'): Uint8ClampedArray {
        const data = new Uint8ClampedArray(pixels * 4);
        const palette = [[255, 255, 255], [0, 0, 0], [31, 31, 31], [252, 65, 61], [70, 130, 200], [200, 200, 201]];
        for (let i = 0; i < pixels; i++) {
            let px: number[];
            if (kind === 'noise') {
                px = [rand() * 256, rand() * 256, rand() * 256, rand() * 256];
            } else if (kind === 'alpha-edges') {
                px = [...palette[Math.floor(rand() * palette.length)], [0, 25, 26, 127, 128, 255][Math.floor(rand() * 6)]];
            } else if (kind === 'many-colours') {
                // 4096 buckets' worth of distinct colours, to fill the histogram
                px = [(i % 16) * 16 + 3, (Math.floor(i / 16) % 16) * 16 + 5, (Math.floor(i / 256) % 16) * 16 + 9, 255];
            } else {
                px = [...palette[Math.floor(rand() * 3 + (i % 7 === 0 ? 3 : 0))], rand() < 0.1 ? 0 : 255];
            }
            data.set(px, i * 4);
        }
        return data;
    }

    const shapes: Array<[number, number]> = [
        [1, 1], [1, 7], [7, 1], [2, 2], [3, 5], [8, 8], [13, 9], [32, 32], [64, 64], [64, 23], [100, 100], [128, 128], [200, 80],
    ];

    it.each(shapes)('%i × %i pixels, every kind of content', (w, h) => {
        for (const kind of ['noise', 'few-colours', 'alpha-edges', 'many-colours'] as const) {
            const data = buffer(w * h, kind);
            expect(imageStats(data, w)).toEqual(referenceImageStats(data, w));
        }
    });

    it('a width that does not divide the buffer (a ragged last row)', () => {
        for (const [pixels, w] of [[10, 3], [17, 4], [50, 7], [4096, 63]]) {
            const data = buffer(pixels, 'few-colours');
            expect(imageStats(data, w)).toEqual(referenceImageStats(data, w));
        }
    });

    it('width 0, a width past the buffer, no pixels', () => {
        const data = buffer(16, 'few-colours');
        expect(imageStats(data, 0)).toEqual(referenceImageStats(data, 0));
        expect(imageStats(data, 99)).toEqual(referenceImageStats(data, 99));
        expect(imageStats(new Uint8ClampedArray(0), 4)).toEqual(referenceImageStats(new Uint8ClampedArray(0), 4));
        expect(imageStats(new Uint8ClampedArray(0), 0)).toEqual(referenceImageStats(new Uint8ClampedArray(0), 0));
    });

    it('a plain Uint8Array, and the fixtures above', () => {
        const data = new Uint8Array(buffer(64 * 64, 'alpha-edges'));
        expect(imageStats(data, 64)).toEqual(referenceImageStats(data, 64));
        for (const fixture of [diagram, antialiasedDiagram, photo, brightPhoto, productOnWhite, whiteOnWhite, losslessProductOnWhite, yellowBanner, blackLogo, darkCutout, darkPhoto, empty, lockup, badge]) {
            expect(stats(fixture)).toEqual(referenceImageStats(fixture, N));
        }
    });

    it('keeps no state between calls (the histogram is fresh each time)', () => {
        const a = buffer(64 * 64, 'many-colours');
        const b = buffer(64 * 64, 'few-colours');
        const first = imageStats(b, 64);
        imageStats(a, 64);
        expect(imageStats(b, 64)).toEqual(first);
    });
});

describe('flat graphic test', () => {
    it('needs few colours and exactly-flat runs of them', () => {
        expect(isFlatGraphic(stats(diagram))).toBe(true);
        expect(isFlatGraphic(stats(antialiasedDiagram))).toBe(true);
        expect(isFlatGraphic(stats(photo))).toBe(false);
        expect(isFlatGraphic(stats(productOnWhite))).toBe(false);
        // a few colours, but smooth: a gradient is not a graphic
        expect(isFlatGraphic(stats(whiteOnWhite))).toBe(false);
    });
});

describe('triage', () => {
    it('inverts flat graphics (diagrams, charts, documents)', () => {
        expect(triageImage(stats(diagram), BIG)).toEqual({treatment: 'invert', reason: 'diagram'});
        expect(triageImage(stats(antialiasedDiagram), BIG)).toEqual({treatment: 'invert', reason: 'diagram'});
    });

    it('never inverts a photo: a product shot on a white background is dimmed hard', () => {
        expect(triageImage(stats(productOnWhite), BIG)).toEqual({treatment: 'glare', reason: 'mostly-white'});
        expect(triageImage(stats(whiteOnWhite), BIG)).toEqual({treatment: 'glare', reason: 'mostly-white'});
    });

    it('dims a dark subject on a white backdrop as hard as any product shot on white', () => {
        const s = stats(darkOnWhite);
        // under both cuts that used to decide: "mostly white" (0.3) and "bright" (0.45)
        expect(s.nearWhite).toBeLessThan(0.3);
        expect(s.meanY).toBeLessThan(0.45);
        expect(triageImage(s, BIG, {photoFormat: true})).toEqual({treatment: 'glare', reason: 'white-backdrop'});
    });

    it('leaves alone a dark image with as much white inside it and none on its edge', () => {
        const s = stats(whiteInsideDark);
        expect(s.nearWhite).toBeGreaterThan(0.2);
        expect(triageImage(s, BIG, {photoFormat: true})).toEqual({treatment: 'none', reason: 'ok'});
    });

    it('the white-backdrop cut is on the ring: 0.5', () => {
        const s = stats(darkOnWhite);
        expect(triageImage({...s, borderNearWhite: 0.5}, BIG).treatment).toBe('glare');
        expect(triageImage({...s, borderNearWhite: 0.4999}, BIG).treatment).toBe('none');
    });

    it('a white backdrop is glare for a bright subject as well, so it lands where its neighbours do (adr/0018)', () => {
        const s = stats(brightOnWhite);
        expect(s.nearWhite).toBeLessThan(0.3);
        expect(s.meanY).toBeGreaterThanOrEqual(0.45); // "bright": 60% before
        expect(s.borderNearWhite).toBe(1);
        expect(triageImage(s, BIG, {photoFormat: true})).toEqual({treatment: 'glare', reason: 'white-backdrop'});
        // the same stats with a ring that is not white are a bright photo: dim, as before
        expect(triageImage({...s, borderNearWhite: 0.4999}, BIG)).toEqual({treatment: 'dim', reason: 'bright'});
        expect(triageImage({...s, borderNearWhite: 0.5}, BIG)).toEqual({treatment: 'glare', reason: 'white-backdrop'});
        expect(triageImage(stats(brightPhoto), BIG)).toEqual({treatment: 'dim', reason: 'bright'});
    });

    it('a white backdrop takes the tier it came to: mostly white keeps its own reason', () => {
        const s = stats(darkOnWhite);
        expect(triageImage({...s, nearWhite: 0.3}, BIG)).toEqual({treatment: 'glare', reason: 'mostly-white'});
        expect(triageImage({...s, meanY: 0.45}, BIG)).toEqual({treatment: 'glare', reason: 'white-backdrop'});
        expect(triageImage({...s, meanY: 0.45, borderNearWhite: 0.3}, BIG)).toEqual({treatment: 'dim', reason: 'bright'});
    });

    it('a bright cut-out has no backdrop: a white ring of opaque pixels does not make it glare (adr/0017, adr/0018)', () => {
        const base = stats(paleStick); // ring 1, over 90% transparent
        expect(base.borderNearWhite).toBe(1);
        expect(triageImage({...base, meanY: 0.6, opaque: 0.9, transparent: 0.3}, BIG)).toEqual({treatment: 'dim', reason: 'bright'}); // 0.3: a cut-out
        expect(triageImage({...base, meanY: 0.6, opaque: 0.9, transparent: 0.2999}, BIG)).toEqual({treatment: 'glare', reason: 'white-backdrop'});
        expect(triageImage({...base, meanY: 1, opaque: 0.45}, BIG)).toEqual({treatment: 'dim', reason: 'bright'});
    });

    it('a cut-out has no backdrop on the dark side either: a white ring of opaque pixels does not make it glare (adr/0018, amended 2026-12-23)', () => {
        const s = stats(greyBoxCutout);
        expect(s.transparent).toBeGreaterThanOrEqual(0.3);
        expect(s.meanY).toBeLessThan(0.45); // not bright over its opaque pixels: it reaches the tail of triageImage
        expect(s.nearWhite).toBeLessThan(0.3);
        expect(s.borderNearWhite).toBe(1);
        expect(triageImage(s, BIG)).toEqual({treatment: 'none', reason: 'ok'});
        expect(triageImage(s, BIG, {photoFormat: true})).toEqual({treatment: 'none', reason: 'ok'});
    });

    it('the transparent guard of the dark tail is on 0.3, as the bright branch has it: under it the ring is a backdrop', () => {
        const base = stats(greyBoxCutout);
        expect(triageImage({...base, transparent: 0.3}, BIG)).toEqual({treatment: 'none', reason: 'ok'});
        expect(triageImage({...base, transparent: 0.2999}, BIG)).toEqual({treatment: 'glare', reason: 'white-backdrop'});
        // an image that fills its box keeps the rule: the dark subject on white of adr/0016
        expect(triageImage({...base, transparent: 0}, BIG)).toEqual({treatment: 'glare', reason: 'white-backdrop'});
        expect(triageImage({...stats(darkOnWhite)}, BIG, {photoFormat: true})).toEqual({treatment: 'glare', reason: 'white-backdrop'});
    });

    it('the same cut-out gets one verdict whichever side it is sampled at: its ring says nothing about a backdrop', () => {
        const base = stats(greyBoxCutout);
        // the matchbox of adr/0017 flipped between glare and none with the sample side: the ring moves by a pixel or two
        for (const borderNearWhite of [0, 0.4999, 0.5, 0.75, 1]) {
            expect(triageImage({...base, borderNearWhite}, BIG)).toEqual({treatment: 'none', reason: 'ok'});
        }
    });

    it('an icon-sized dark subject on white is still left alone, as any small image is', () => {
        expect(triageImage(stats(darkOnWhite), ICON)).toEqual({treatment: 'none', reason: 'too-small'});
    });

    it('never inverts a lossless product shot on pure white: flat in a palette count and pixel by pixel, but shaded', () => {
        const s = stats(losslessProductOnWhite);
        expect(s.nearWhite).toBeGreaterThan(0.45);
        expect(isFlatGraphic(s)).toBe(true); // the palette and flatness tests alone would invert it
        expect(triageImage(s, BIG)).toEqual({treatment: 'glare', reason: 'mostly-white'});
    });

    it('the exact-colour gate is the cause, and a caller with full-resolution stats can lift it', () => {
        const s = stats(losslessProductOnWhite);
        expect(triageImage({...s, exactTop64: 0.86}, BIG)).toEqual({treatment: 'invert', reason: 'diagram'});
        expect(triageImage({...s, exactTop64: 0.8599}, BIG).treatment).toBe('glare');
        expect(triageImage(s, BIG, {minExactTop64: 0})).toEqual({treatment: 'invert', reason: 'diagram'});
    });

    it('never inverts a JPEG, however flat it looks', () => {
        expect(triageImage(stats(diagram), BIG, {photoFormat: true})).toEqual({treatment: 'glare', reason: 'mostly-white'});
    });

    it('dims bright photos and never inverts them', () => {
        expect(triageImage(stats(brightPhoto), BIG)).toEqual({treatment: 'dim', reason: 'bright'});
    });

    it('dims a bright flat image that is not near-white (a banner) instead of leaving it', () => {
        expect(triageImage(stats(yellowBanner), BIG).treatment).toBe('dim');
    });

    it('leaves a pale object cut out on transparency alone: most of its box is the dark page showing through (adr/0017)', () => {
        const s = stats(paleStick);
        expect(s.meanY).toBeGreaterThan(0.45); // bright over its opaque pixels: the old rule dimmed it to 60%
        expect(s.opaque).toBeLessThan(0.1);
        expect(s.meanY * s.opaque).toBeLessThan(0.1); // what it paints over its box
        expect(s.borderNearWhite).toBe(1); // and a ring of near white that is no backdrop: not the white-backdrop rule either
        expect(triageImage(s, BIG)).toEqual({treatment: 'none', reason: 'light-cut-out'});
    });

    it('a cut-out is bright from 0.45 of light over its whole box: brightness times the opaque share', () => {
        const base = stats(paleStick);
        expect(triageImage({...base, meanY: 1, opaque: 0.45}, BIG)).toEqual({treatment: 'dim', reason: 'bright'});
        expect(triageImage({...base, meanY: 1, opaque: 0.4499}, BIG)).toEqual({treatment: 'none', reason: 'light-cut-out'});
        // a big pale cut-out that fills its box is still a bright thing on a dark page
        expect(triageImage({...base, meanY: 0.6, opaque: 0.9}, BIG)).toEqual({treatment: 'dim', reason: 'bright'});
        // an opaque photo is judged as before: its opaque share is 1
        expect(triageImage(stats(brightPhoto), BIG)).toEqual({treatment: 'dim', reason: 'bright'});
        // mostly white stays glare, however little of the box it fills (that tier is not this rule's)
        expect(triageImage({...base, nearWhite: 0.3, meanY: 0.9}, BIG)).toEqual({treatment: 'glare', reason: 'mostly-white'});
    });

    it('leaves ordinary and dark photos alone', () => {
        expect(triageImage(stats(photo), BIG).treatment).toBe('none');
        expect(triageImage(stats(darkPhoto), BIG).treatment).toBe('none');
    });

    it('inverts flat dark line art on transparency, even icon-sized, so it does not vanish', () => {
        expect(triageImage(stats(blackLogo), BIG)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(stats(blackLogo), ICON)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(stats(blackLogo), {width: 8, height: 8}).treatment).toBe('none');
    });

    it('leaves a shaded dark product cut-out alone: it is a photo, and dark on dark is no glare', () => {
        expect(triageImage(stats(darkCutout), BIG)).toEqual({treatment: 'none', reason: 'ok'});
    });

    it('inverts a lockup (dark lettering beside a coloured mark on transparency), whose lettering would vanish', () => {
        const s = stats(lockup);
        expect(s.dark).toBeGreaterThan(0.35);
        expect(s.dark).toBeLessThan(0.7); // the monochrome rule alone does not catch it
        expect(triageImage(s, GMAIL_LOGO)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(s, ICON)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(s, BIG)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'}); // flat, so even large
    });

    it('a shaded cut-out is told from line art by its flatness alone, wherever the cut is', () => {
        const art = stats(blackLogo);
        expect(triageImage({...art, flatness: 0.35}, BIG)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage({...art, flatness: 0.3499}, BIG)).toEqual({treatment: 'none', reason: 'ok'});
        // the palette does not matter (a shaded dark cut-out and antialiased lettering share the 4-bit buckets)
        expect(triageImage({...art, flatness: 0.4, paletteTop8: 0.5}, BIG).treatment).toBe('invert');
        // icon-sized, anything dark on transparency is inverted, flat or not
        expect(triageImage({...art, flatness: 0.1}, ICON).treatment).toBe('invert');
    });

    it('does not invert what has white in it on transparency: that would hide the white', () => {
        const s = stats(badge);
        expect(s.nearWhite).toBeGreaterThan(0.05);
        expect(s.dark).toBeGreaterThan(0.35);
        expect(s.dark).toBeLessThan(0.7); // so only the white keeps the lockup rule off
        expect(triageImage(s, GMAIL_LOGO).treatment).toBe('none');
        expect(triageImage(s, ICON).treatment).toBe('none');
    });

    it('skips small images and empty ones', () => {
        expect(triageImage(stats(diagram), ICON)).toEqual({treatment: 'none', reason: 'too-small'});
        expect(triageImage(stats(empty), BIG)).toEqual({treatment: 'none', reason: 'empty'});
    });

    it('dims only large images while they are being analysed', () => {
        expect(shouldDimWhilePending(BIG)).toBe(true);
        expect(shouldDimWhilePending({width: 100, height: 100})).toBe(false);
    });
});

/**
 * Stats measured on real images (a 101-image corpus of products, photos, charts, logos and
 * dark cut-outs; sampled 64 px, nearest neighbour, in Firefox, as inject/image-triage does),
 * so the thresholds are held to reality and not only to the synthetic samples above.
 * Only the numbers are kept here, never the images (adr/0003 has the method).
 */
describe('triage of real images', () => {
    const real = (opaque: number, transparent: number, meanY: number, nearWhite: number, dark: number, paletteTop8: number, flatness: number, exactTop64: number, borderNearWhite = 0): ImageStats =>
        ({opaque, transparent, meanY, nearWhite, dark, paletteTop8, flatness, exactTop64, borderNearWhite});

    const cases: Array<[string, ImageStats, boolean, string]> = [
        // [name, stats, stored as JPEG, expected treatment]
        ['Amazon white mugs on white (JPEG): looks flat in a palette count, is not', real(1, 0, 0.86, 0.64, 0, 1.0, 0.36, 1.0), true, 'glare'],
        ['Amazon product shot on white (JPEG)', real(1, 0, 0.71, 0.6, 0.17, 0.8, 0.36, 0.69), true, 'glare'],
        ['Amazon product shot on white (JPEG), mostly flat palette', real(1, 0, 0.83, 0.74, 0.03, 0.88, 0.42, 0.82), true, 'glare'],
        ['eBay sneaker, half white (WebP)', real(1, 0, 0.41, 0.4, 0.59, 0.98, 0.4, 0.92), false, 'glare'],
        ['eBay product, bright (WebP)', real(1, 0, 0.76, 0.43, 0, 0.93, 0.33, 0.63), false, 'glare'],
        ['eBay product, mid-bright (WebP)', real(1, 0, 0.58, 0.34, 0.09, 0.47, 0.23, 0.31), false, 'glare'],
        ['cat photo', real(1, 0, 0.4, 0.04, 0.2, 0.36, 0.02, 0.11), true, 'none'],
        // a dark subject on a white backdrop: under the 0.3 "mostly white" cut and the 0.45 "bright" one, but white all
        // round the edge (adr/0016). Real samples from the Amazon search page where a sponsored kettle stayed white beside
        // its dimmed neighbour, and from an eBay search
        ['Amazon black kettle on white (JPEG)', real(1, 0, 0.36, 0.25, 0.48, 0.69, 0.25, 0.53, 0.87), true, 'glare'],
        ['Amazon dark product on white (JPEG): the least white edge of the 8 on the page (0.70)', real(1, 0, 0.29, 0.22, 0.59, 0.73, 0.23, 0.5, 0.7), true, 'glare'],
        ['eBay boxed pale green kettle on white (JPEG): the least white edge of all 9 (0.56)', real(1, 0, 0.33, 0.17, 0.42, 0.36, 0.05, 0.13, 0.56), true, 'glare'],
        // white inside, little on the edge: left alone
        ['Goodreads cover, white lettering on black (JPEG)', real(1, 0, 0.25, 0.19, 0.63, 0.79, 0.43, 0.64, 0.09), true, 'none'],
        ['BBC News crowd under a white sky (JPEG): the most white-edged photo left alone (0.42)', real(1, 0, 0.33, 0.25, 0.43, 0.4, 0.16, 0.26, 0.42), true, 'none'],
        // a lossless product shot on pure white is not a JPEG, and a palette count and its flatness read it as a graphic
        ['bottles on pure white (lossless): flat enough to pass the palette tests, held by its shades', real(1, 0, 0.83, 0.77, 0.09, 0.85, 0.69, 0.81), false, 'glare'],
        ['white mugs on pure white (lossless)', real(1, 0, 0.87, 0.64, 0, 1.0, 0.46, 1.0), false, 'glare'],
        ['GitHub mark: black logo on transparency', real(0.43, 0.56, 0.01, 0, 1, 1, 0.95, 1.0), false, 'invert'],
        ['Nike swoosh: black logo on transparency', real(0.26, 0.73, 0, 0, 1, 1, 1, 1.0), false, 'invert'],
        ['wordmark on transparency, antialiased (Plug.dj)', real(0.24, 0.7, 0.11, 0, 0.91, 1.0, 0.63, 1.0), false, 'invert'],
        ['wordmark on transparency, thin (flattest of the corpus that is least flat)', real(0.11, 0.86, 0, 0, 1, 1, 0.6, 1.0), false, 'invert'],
        ['line chart on white (StatCounter)', real(1, 0, 0.94, 0.88, 0, 0.91, 0.75, 0.9), false, 'invert'],
        ['stacked bar chart on white (Wikimedia statistics)', real(1, 0, 0.81, 0.75, 0.11, 0.91, 0.7, 0.92), false, 'invert'],
        ['document screenshot (RFC)', real(1, 0, 0.96, 0.94, 0.02, 0.98, 0.85, 0.97), false, 'invert'],
        ['math formula on white', real(1, 0, 0.96, 0.91, 0, 0.99, 0.85, 0.98), false, 'invert'],
        ['logo on white (Simon & Schuster)', real(1, 0, 0.87, 0.83, 0.1, 0.95, 0.69, 0.94), false, 'invert'],
        // the price of the exact-colour gate: a busy table (0.82) is dimmed, not inverted
        ['Wikipedia table on white: dimmed, not inverted', real(1, 0, 0.85, 0.81, 0.07, 0.87, 0.63, 0.82), false, 'glare'],
        ['shaded dark phone cut-out (BlackBerry)', real(0.63, 0.36, 0.04, 0, 0.93, 0.91, 0.22, 0.6), false, 'none'],
        ['shaded dark laptop cut-out (MacBook)', real(0.65, 0.33, 0.29, 0.03, 0.52, 0.78, 0.21, 0.71), false, 'none'],
        ['dark earbuds cut-out, the flattest of its kind (0.13 here; 0.28 at other sample sizes)', real(0.36, 0.64, 0.02, 0, 0.98, 0.99, 0.13, 0.91), false, 'none'],
        // pale objects cut out on transparency (adr/0017), the matches of nicklevesque.com (PNGs, 64 px nearest-neighbour
        // samples, 2026-12-22): bright over their opaque pixels, little of their box. The first two were dimmed to 60%
        ['pale matchstick cut-out (nicklevesque.com): 0.62 over its pixels, 0.06 over its box', real(0.101, 0.832, 0.62, 0.086, 0.041, 0.751, 0.015, 0.792, 0), false, 'none'],
        ['matchbox cut-out (nicklevesque.com): 0.453 over its pixels, 0.21 over its box', real(0.472, 0.42, 0.453, 0.117, 0.169, 0.407, 0.044, 0.598, 0.333), false, 'none'],
        ['burnt match cut-out (nicklevesque.com): never was bright (0.384)', real(0.099, 0.839, 0.384, 0.009, 0.294, 0.542, 0.022, 0.709, 0), false, 'none'],
    ];

    it.each(cases)('%s', (_name, s, photoFormat, treatment) => {
        expect(triageImage(s, BIG, {photoFormat}).treatment).toBe(treatment);
    });

    // ssl.gstatic.com/ui/v1/icons/mail/rfr/logo_gmail_lockup_default_2x_r7.png (a PNG <img>, not an SVG nor a
    // CSS background): #1f1f1f lettering beside a coloured M, 82% transparent. Antialiased strokes make it
    // less flat in a 64 px sample (0.41-0.46 at sample sides 48-80) than a vector logo (0.6-1.0), but far
    // flatter than any dark cut-out measured (0.28 at most), so it is inverted at every size.
    const gmailLogo = real(0.16, 0.82, 0.19, 0, 0.4, 0.77, 0.46, 0.97);

    it('Gmail header logo: dark lettering beside a coloured mark on transparency', () => {
        expect(isFlatGraphic(gmailLogo)).toBe(false); // so it is not the flat-graphic test that inverts it
        expect(triageImage(gmailLogo, GMAIL_LOGO)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(gmailLogo, ICON)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
    });

    it('a large rendering of the Gmail logo is inverted too, unlike a dark product cut-out', () => {
        expect(triageImage(gmailLogo, BIG)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
    });
});

/**
 * The CSS background path samples about 1024 pixels (32×32) and asks isFlatBackgroundGraphic whether to invert a
 * light image. Real stats of that sample (adr/0003, "The CSS background path"), made the way the path makes it:
 * canvas drawImage without smoothing, k = sqrt(1024 / pixels), sizes rounded up. Of 14 images that reach the gate
 * (light, not transparent, not a JPEG, at most 512×512, flat) one is a product shot, the bottles on pure white.
 */
describe('flat background graphic (a ~1024-pixel sample of a CSS background image)', () => {
    const real = (opaque: number, transparent: number, meanY: number, nearWhite: number, dark: number, paletteTop8: number, flatness: number, exactTop64: number): ImageStats =>
        ({opaque, transparent, meanY, nearWhite, dark, paletteTop8, flatness, exactTop64, borderNearWhite: 0});

    // the same bottles, 32×25 (784 pixels: the most exact of 7 budgets), 37×29 (1024: what ships), 55×43 (2304)
    const bottles = [
        real(1, 0, 0.83, 0.77, 0.08, 0.86, 0.64, 0.844),
        real(1, 0, 0.84, 0.78, 0.09, 0.86, 0.65, 0.834),
        real(1, 0, 0.83, 0.78, 0.08, 0.85, 0.67, 0.818),
    ];
    const charts: Array<[string, ImageStats]> = [
        ['line chart (StatCounter), 64×37: the least exact chart of the corpus', real(1, 0, 0.94, 0.88, 0, 0.91, 0.76, 0.899)],
        ['line chart (StatCounter), 43×25', real(1, 0, 0.95, 0.89, 0, 0.94, 0.75, 0.927)],
        ['map with a legend (Human trafficking in Europe)', real(1, 0, 0.81, 0.79, 0.03, 0.92, 0.69, 0.92)],
        ['stacked bars (Wikimedia statistics)', real(1, 0, 0.8, 0.74, 0.09, 0.91, 0.68, 0.928)],
        ['logo on white (Simon & Schuster)', real(1, 0, 0.87, 0.84, 0.08, 0.94, 0.67, 0.938)],
        ['document screenshot (RFC, resized to 512 px first)', real(1, 0, 0.95, 0.92, 0, 0.98, 0.79, 0.973)],
        ['math formula on white', real(1, 0, 0.98, 0.96, 0, 1, 0.9, 1)],
    ];

    it('a lossless product shot on pure white passes the palette and flatness tests, and is held by its shades', () => {
        for (const s of bottles) {
            expect(isFlatGraphic(s)).toBe(true);
            expect(isFlatBackgroundGraphic(s)).toBe(false);
        }
    });

    it.each(charts)('keeps inverting %s', (_name, s) => {
        expect(isFlatBackgroundGraphic(s)).toBe(true);
    });

    it('cuts at 0.87, between the most exact product (0.844) and the least exact chart (0.899)', () => {
        expect(isFlatBackgroundGraphic({...bottles[1], exactTop64: 0.87})).toBe(true);
        expect(isFlatBackgroundGraphic({...bottles[1], exactTop64: 0.8699})).toBe(false);
    });

    it('still needs a flat graphic, however exact its colours', () => {
        expect(isFlatBackgroundGraphic({...bottles[1], flatness: 0.59, exactTop64: 1})).toBe(false);
        expect(isFlatBackgroundGraphic({...bottles[1], paletteTop8: 0.79, exactTop64: 1})).toBe(false);
    });
});

describe('photo formats', () => {
    it('trusts the MIME type when it is known', () => {
        expect(isPhotoFormat('https://cdn.example/a', 'image/jpeg')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/a', 'image/pjpeg')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/a.jpg', 'image/png')).toBe(false);
        expect(isPhotoFormat('https://cdn.example/a.jpg', 'image/webp')).toBe(false);
    });

    it('else reads a data: header or the file extension, ignoring the query', () => {
        expect(isPhotoFormat('data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
        expect(isPhotoFormat('data:image/png;base64,iVBOR')).toBe(false);
        expect(isPhotoFormat('https://m.media-amazon.com/images/I/515C28C5kIL._AC_UL640_QL65_.jpg')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/photo.JPEG?w=300')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/logo.png?format=jpg')).toBe(false);
        expect(isPhotoFormat('https://cdn.example/photo')).toBe(false);
        expect(isPhotoFormat('')).toBe(false);
    });
});

describe('large light background images: overlay + reveal', () => {
    it('reveal and element selectors keep pseudo-elements in the right place', () => {
        expect(revealSelector('.hero')).toBe(`.hero[${REVEAL_ATTR}]`);
        expect(revealSelector(' .hero::before ')).toBe(`.hero[${REVEAL_ATTR}]::before`);
        expect(revealSelector('.card:after')).toBe(`.card[${REVEAL_ATTR}]:after`);
        expect(elementSelector('.hero::before')).toBe('.hero');
        expect(elementSelector('.album .tile')).toBe('.album .tile');
    });

    it('overlays with an inset shadow (text stays crisp), lifts it while revealed, no motion when reduced', () => {
        const css = overlayCSS(['.hero', '.tile::before']);
        expect(css).toContain('.hero, .tile::before {');
        expect(css).toContain(`box-shadow: ${OVERLAY_SHADOW} !important;`);
        expect(css).toContain(`.hero[${REVEAL_ATTR}], .tile[${REVEAL_ATTR}]::before {`);
        expect(css).toContain('@media (prefers-reduced-motion: reduce)');
        expect(overlayCSS([])).toBe('');
    });

    it('dimmed images (both strengths) and pending ones are revealed, inverted diagrams are not', () => {
        const css = triageCSS('dynamic');
        expect(css).toContain(
            `img[${IMAGE_ATTR}="dim"][${REVEAL_ATTR}], img[${IMAGE_ATTR}="glare"][${REVEAL_ATTR}], img[${IMAGE_ATTR}="pending"][${REVEAL_ATTR}] { filter: none !important; }`,
        );
        expect(css).not.toContain(`img[${IMAGE_ATTR}="invert"][${REVEAL_ATTR}]`);
    });

    it('an inline-style background photo is marked with an attribute, which overlayCSS styles like a selector', () => {
        expect(INLINE_OVERLAY_SELECTOR).toBe(`[${INLINE_OVERLAY_ATTR}]`);
        const css = overlayCSS([INLINE_OVERLAY_SELECTOR]);
        expect(css).toContain(`${INLINE_OVERLAY_SELECTOR} {`);
        expect(css).toContain(`[${INLINE_OVERLAY_ATTR}][${REVEAL_ATTR}] {`);
    });
});

describe('dim strengths', () => {
    it('glare is darker than dim, pending is as dark as the darkest verdict, the overlay matches glare', () => {
        expect(GLARE_BRIGHTNESS).toBeLessThan(DIM_BRIGHTNESS);
        expect(PENDING_BRIGHTNESS).toBe(GLARE_BRIGHTNESS);
        // an overlay of alpha a leaves (1 - a) of the colour, as brightness(1 - a) would
        const alpha = Number(/rgba\(0, 0, 0, ([0-9.]+)\)/.exec(OVERLAY_SHADOW)![1]);
        expect(Math.round((1 - alpha) * 100)).toBe(GLARE_BRIGHTNESS);
    });
});

describe('SVG images', () => {
    it('knows an SVG by MIME type, data: header or file extension', () => {
        expect(isSVG('https://cdn.example/a', 'image/svg+xml')).toBe(true);
        expect(isSVG('https://cdn.example/a.svg', 'image/png')).toBe(false);
        expect(isSVG('data:image/svg+xml;base64,PHN2Zz4=')).toBe(true);
        expect(isSVG('data:image/png;base64,iVBOR')).toBe(false);
        expect(isSVG('https://cdn.example/logo.SVG?v=2')).toBe(true);
        expect(isSVG('https://cdn.example/logo.svgz')).toBe(true);
        expect(isSVG('https://cdn.example/logo.png?format=svg')).toBe(false);
        expect(isSVG('')).toBe(false);
    });

    it('keeps an SVG that already has a size', () => {
        const text = '<svg xmlns="http://www.w3.org/2000/svg" width="120px" height=\'40\' viewBox="0 0 12 4"><path/></svg>';
        expect(sizeSVG(text)).toEqual({text, width: 120, height: 40});
    });

    it('gives a viewBox-only SVG the size of its viewBox', () => {
        const sized = sizeSVG('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><path d="M0 0"/></svg>')!;
        expect([sized.width, sized.height]).toEqual([24, 12]);
        expect(sized.text).toBe('<svg width="24" height="12" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><path d="M0 0"/></svg>');
    });

    it('replaces a size that is not in pixels (100%) with the viewBox\'s, comma-separated viewBoxes included', () => {
        const sized = sizeSVG('<svg width="100%" height="100%" viewBox="0,0,50,20"></svg>')!;
        expect([sized.width, sized.height]).toEqual([50, 20]);
        expect(sized.text).toBe('<svg width="50" height="20" viewBox="0,0,50,20"></svg>');
    });

    it('gives up on an SVG with no size and no usable viewBox, or on text that is no SVG', () => {
        expect(sizeSVG('<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>')).toBeNull();
        expect(sizeSVG('<svg viewBox="0 0 0 0"></svg>')).toBeNull();
        expect(sizeSVG('<svg viewBox="0 0 10"></svg>')).toBeNull();
        expect(sizeSVG('<html></html>')).toBeNull();
    });
});

describe('stylesheets per engine', () => {
    it('dynamic: filters on the image itself, glare dimmed harder than dim, pending as dark as glare, motion only when allowed', () => {
        const css = triageCSS('dynamic');
        expect(css).toContain(`img[${IMAGE_ATTR}="invert"] { filter: invert(90%) hue-rotate(180deg) !important; }`);
        expect(css).toContain(`img[${IMAGE_ATTR}="dim"] { filter: brightness(60%) !important; }`);
        expect(css).toContain(`img[${IMAGE_ATTR}="glare"] { filter: brightness(40%) !important; }`);
        expect(css).toContain(`img[${IMAGE_ATTR}="pending"] { filter: brightness(40%) !important; }`);
        expect(css).toContain('prefers-reduced-motion: no-preference');
    });

    it('filter engines: inverting means skipping the engine\'s re-inversion', () => {
        expect(triageCSS('filter')).toBe(`img[${IMAGE_ATTR}="invert"] { filter: none !important; }\n`);
    });
});
