import {bandsClipPath, bandsFillBox, contentSize, cropSample, findWhiteBands, treatmentWithoutBands} from '../../../src/utils/image-bands';
import {imageStats, triageImage} from '../../../src/utils/image-triage';

type Px = [number, number, number, number];

/** An RGBA sample `w`×`h` from a per-pixel function. */
function sample(w: number, h: number, fn: (x: number, y: number) => Px): Uint8ClampedArray {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            data.set(fn(x, y), (y * w + x) * 4);
        }
    }
    return data;
}

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = (amount: number) => Math.round((rand() * 2 - 1) * amount);
const clamp = (v: number) => Math.max(0, Math.min(255, v));

const WHITE: Px = [255, 255, 255, 255];
/** the white of a lossy encoder: 252-255 */
const jpegWhite = (): Px => [clamp(255 - Math.abs(noise(3))), clamp(255 - Math.abs(noise(3))), clamp(255 - Math.abs(noise(3))), 255];
/** a dark, noisy photo */
const darkPx = (): Px => [Math.floor(rand() * 60), Math.floor(rand() * 60), Math.floor(rand() * 60), 255];
/** a mid-tone photo with texture */
const midPx = (): Px => [90 + Math.floor(rand() * 80), 80 + Math.floor(rand() * 80), 70 + Math.floor(rand() * 80), 255];

/** `photo` pixels in a W×H sample, padded with white by `l`, `r`, `t`, `b` pixels */
function padded(w: number, h: number, pad: {l?: number; r?: number; t?: number; b?: number}, photo: () => Px = darkPx) {
    const {l = 0, r = 0, t = 0, b = 0} = pad;
    return sample(w, h, (x, y) => (x < l || x >= w - r || y < t || y >= h - b ? jpegWhite() : photo()));
}

describe('findWhiteBands', () => {
    it('finds the white columns a site pads a portrait with, at both sides', () => {
        const bands = findWhiteBands(padded(64, 56, {l: 10, r: 10}), 64)!;
        expect(bands).not.toBeNull();
        expect(bands.left).toBeCloseTo(11 / 64);
        expect(bands.right).toBeCloseTo(11 / 64);
        expect(bands.top).toBe(0);
        expect(bands.bottom).toBe(0);
    });

    it('finds white rows above and below a wide photo', () => {
        const bands = findWhiteBands(padded(64, 64, {t: 9, b: 9}), 64)!;
        expect(bands.top).toBeCloseTo(10 / 64);
        expect(bands.bottom).toBeCloseTo(10 / 64);
        expect(bands.left).toBe(0);
    });

    it('finds a band at one side only (a photo set against one edge of a white canvas)', () => {
        const bands = findWhiteBands(padded(64, 64, {l: 35}, midPx), 64)!;
        expect(bands.left).toBeCloseTo(36 / 64);
        expect(bands.right).toBe(0);
    });

    it('reads the white of a lossy encoder, not only 255', () => {
        expect(findWhiteBands(padded(64, 64, {l: 8, r: 8}), 64)).not.toBeNull();
    });

    it('leaves a photo with a light edge column alone: the run stops at the first column that is not white', () => {
        // a grey line between the padding and the photo: the run from the edge still counts
        const data = sample(64, 64, (x) => (x < 8 || x >= 56 ? jpegWhite() : x === 8 ? [200, 200, 200, 255] : darkPx()));
        expect(findWhiteBands(data, 64)!.left).toBeCloseTo(9 / 64);
    });

    it('takes a column with a stray non-white pixel as white (under 1% of it)', () => {
        const data = sample(128, 128, (x, y) => (x < 20 || x >= 108 ? (x === 3 && y === 50 ? [10, 10, 10, 255] : jpegWhite()) : darkPx()));
        expect(findWhiteBands(data, 128)!.left).toBeCloseTo(21 / 128);
    });

    it('reports nothing for a photo with no white edge', () => {
        expect(findWhiteBands(padded(64, 64, {}), 64)).toBeNull();
    });

    it('reports nothing for a white that is too thin to be worth hiding (under 8% of the side)', () => {
        expect(findWhiteBands(padded(128, 128, {l: 2, r: 2}), 128)).toBeNull();
        // the white edge of a product shot on white, as the corpus has them (6.5%)
        expect(findWhiteBands(padded(128, 128, {l: 3, r: 5}), 128)).toBeNull();
        expect(findWhiteBands(padded(128, 128, {l: 6, r: 6}), 128)).not.toBeNull();
    });

    it('reports nothing when the white is on both axes: a product on a studio sheet, not padding', () => {
        expect(findWhiteBands(padded(64, 64, {l: 10, r: 10, t: 10, b: 10}), 64)).toBeNull();
    });

    it('tolerates the margins a photo has of its own on the other axis (a few per cent)', () => {
        const bands = findWhiteBands(padded(100, 100, {l: 19, r: 19, t: 3, b: 3}), 100)!;
        expect(bands).not.toBeNull();
        expect(bands.left).toBeCloseTo(0.2);
        // the thin rows are found too, and hidden with the rest
        expect(bands.top).toBeCloseTo(0.04);
    });

    it('reports nothing for a white or almost white image: nothing would be left', () => {
        expect(findWhiteBands(padded(64, 64, {l: 30, r: 30}), 64)).toBeNull();
        expect(findWhiteBands(sample(64, 64, jpegWhite), 64)).toBeNull();
    });

    it('does not count transparent pixels as white', () => {
        const data = sample(64, 64, (x) => (x < 12 || x >= 52 ? [255, 255, 255, 0] : darkPx()));
        expect(findWhiteBands(data, 64)).toBeNull();
    });

    it('does not count light grey as white (a pale wall or a sky)', () => {
        const data = sample(64, 64, (x) => (x < 12 || x >= 52 ? [225, 225, 225, 255] : darkPx()));
        expect(findWhiteBands(data, 64)).toBeNull();
    });

    it('does not count a pale tinted colour as white (cream, a yellow banner)', () => {
        const data = sample(64, 64, (x) => (x < 12 || x >= 52 ? [255, 250, 205, 255] : darkPx()));
        expect(findWhiteBands(data, 64)).toBeNull();
    });

    it('ignores a sample too small to say anything about', () => {
        expect(findWhiteBands(padded(8, 8, {l: 2, r: 2}), 8)).toBeNull();
        expect(findWhiteBands(new Uint8ClampedArray(0), 0)).toBeNull();
    });

    it('widens each band by one cell, so a sample that missed the true edge by less than a cell leaves no white beside the clip', () => {
        // the file's padding ends between cell 19 and 20 of 128; the white cells are 0..19, and the clip must reach cell 20
        const bands = findWhiteBands(padded(128, 128, {l: 20, r: 20}), 128)!;
        expect(bands.left).toBe(21 / 128);
        expect(bands.right).toBe(21 / 128);
        expect(bands.top).toBe(0);
    });

    it('leaves a side with no band at 0, and never widens a band past the last cell', () => {
        const bands = findWhiteBands(padded(64, 64, {l: 35}, midPx), 64)!;
        expect(bands.right).toBe(0);
        expect(bands.left).toBeLessThan(1);
    });
});

describe('treatmentWithoutBands', () => {
    it('takes the photo\'s own treatment when it is as dark as the whole file\'s or darker: hiding white cannot hurt', () => {
        expect(treatmentWithoutBands('glare', 'glare', 1)).toBe('glare');
        expect(treatmentWithoutBands('dim', 'glare', 1)).toBe('glare');
        expect(treatmentWithoutBands('none', 'none', 0.9)).toBe('none');
    });

    it('takes a brighter treatment when what is left has no light edge: the padding was what dimmed it (vivastreet)', () => {
        expect(treatmentWithoutBands('glare', 'none', 0.0)).toBe('none');
        expect(treatmentWithoutBands('glare', 'none', 0.32)).toBe('none');
        expect(treatmentWithoutBands('glare', 'dim', 0.18)).toBe('dim');
        expect(treatmentWithoutBands('dim', 'none', 0.3)).toBe('none');
    });

    it('refuses a brighter treatment when what is left still has a light edge: a product on a studio sheet with a thin pure-white margin', () => {
        // the Thelio shot and the shoe detail of the corpus: 0.43 and 0.46
        expect(treatmentWithoutBands('glare', 'none', 0.43)).toBeNull();
        expect(treatmentWithoutBands('glare', 'none', 0.46)).toBeNull();
        expect(treatmentWithoutBands('glare', 'dim', 0.43)).toBeNull();
        expect(treatmentWithoutBands('dim', 'none', 0.9)).toBeNull();
    });

    it('leaves an inverted image alone, whichever side of the comparison it is on', () => {
        expect(treatmentWithoutBands('invert', 'glare', 0)).toBeNull();
        expect(treatmentWithoutBands('glare', 'invert', 0)).toBeNull();
    });
});

describe('cropSample', () => {
    it('keeps only what the bands leave, with the colours it had', () => {
        const data = sample(64, 64, (x) => (x < 16 || x >= 48 ? WHITE : [x, 7, 9, 255]));
        const crop = cropSample(data, 64, {left: 0.25, right: 0.25, top: 0, bottom: 0}, 64);
        expect(crop.width).toBe(32);
        expect(crop.height).toBe(64);
        // nothing white left, and the pixels are the originals (no smoothing)
        let whites = 0;
        for (let p = 0; p < crop.data.length; p += 4) {
            if (crop.data[p + 1] === 255) {
                whites++;
            }
            expect(crop.data[p + 1]).toBe(7);
            expect(crop.data[p]).toBeGreaterThanOrEqual(16);
            expect(crop.data[p]).toBeLessThan(48);
        }
        expect(whites).toBe(0);
    });

    it('samples the crop down to the side asked for', () => {
        const data = sample(256, 224, () => darkPx());
        const crop = cropSample(data, 256, {left: 0.2, right: 0.2, top: 0, bottom: 0}, 64);
        expect(Math.max(crop.width, crop.height)).toBe(64);
        expect(crop.data.length).toBe(crop.width * crop.height * 4);
        // 134 x 224 -> 38 x 64
        expect(crop.width / crop.height).toBeCloseTo(((1 - 0.4) * 256) / 224, 1);
    });

    it('never makes the crop bigger than the sample', () => {
        const data = sample(32, 32, () => darkPx());
        const crop = cropSample(data, 32, {left: 0.1, right: 0.1, top: 0, bottom: 0}, 64);
        expect(crop.height).toBe(32);
    });

    it('crops rows as well', () => {
        const data = sample(64, 64, (_, y) => (y < 16 ? WHITE : [4, 4, 4, 255]));
        const crop = cropSample(data, 64, {left: 0, right: 0, top: 0.25, bottom: 0}, 64);
        expect(crop.height).toBe(48);
        expect(crop.data[0]).toBe(4);
    });
});

describe('the triage of what the bands leave', () => {
    const RENDERED = {width: 466, height: 411};
    const triage = (data: Uint8ClampedArray, w: number, size = RENDERED) => triageImage(imageStats(data, w), size, {photoFormat: true}).treatment;

    it('a dark photo padded with white is "glare" as a whole and "none" without its padding', () => {
        // 16% of the width at each side, as on vivastreet: 32% white, over the 30% "mostly white" cut
        const data = padded(64, 56, {l: 10, r: 10});
        const bands = findWhiteBands(data, 64)!;
        expect(triage(data, 64)).toBe('glare');
        const crop = cropSample(data, 64, bands, 64);
        expect(triage(crop.data, crop.width, contentSize(RENDERED, bands))).toBe('none');
    });

    it('a mid-tone photo padded with white loses the dimming its padding brought', () => {
        const data = padded(64, 56, {l: 10, r: 10}, midPx);
        const bands = findWhiteBands(data, 64)!;
        const crop = cropSample(data, 64, bands, 64);
        expect(triage(data, 64)).not.toBe('none');
        expect(triage(crop.data, crop.width, contentSize(RENDERED, bands))).toBe('none');
    });

    it('a white product in a padded frame is still glare once the padding is off', () => {
        // a white washing machine: the photo itself is white on a pale wall, all round
        const product = (x: number, y: number): Px => {
            const v = 232 + Math.round(((x + y) / 120) * 14) + noise(1);
            return [v, v, v, 255];
        };
        const data = sample(64, 56, (x, y) => (x < 10 || x >= 54 ? jpegWhite() : product(x, y)));
        const bands = findWhiteBands(data, 64);
        // its own 232-246 is not paper (min channel under 240 at most of the photo): the bands stop at the photo
        expect(bands).not.toBeNull();
        const crop = cropSample(data, 64, bands!, 64);
        expect(triage(crop.data, crop.width, contentSize(RENDERED, bands!))).not.toBe('none');
    });
});

describe('contentSize', () => {
    it('is the box without its bands', () => {
        expect(contentSize({width: 400, height: 300}, {left: 0.1, right: 0.2, top: 0, bottom: 0.1})).toEqual({width: 280, height: 270});
    });
});

describe('bandsClipPath', () => {
    it('is an inset in the order top right bottom left, as per cent of the box', () => {
        expect(bandsClipPath({top: 0, right: 0.158, bottom: 0.02, left: 0.1})).toBe('inset(0% 15.8% 2% 10%)');
    });

    it('keeps the numbers short', () => {
        expect(bandsClipPath({top: 0, right: 1 / 3, bottom: 0, left: 1 / 3})).toBe('inset(0% 33.333% 0% 33.333%)');
    });
});

describe('bandsFillBox', () => {
    const natural = {width: 872, height: 768};

    it('trusts object-fit: fill: the image is stretched to the box, so its shares are the box\'s', () => {
        expect(bandsFillBox({width: 895, height: 788}, natural, 'fill')).toBe(true);
        expect(bandsFillBox({width: 200, height: 400}, natural, 'fill')).toBe(true);
    });

    it('trusts any fit when the box has the image\'s own proportions (a listing thumbnail one pixel off)', () => {
        expect(bandsFillBox({width: 466, height: 411}, natural, 'cover')).toBe(true);
        expect(bandsFillBox({width: 466, height: 410}, natural, 'contain')).toBe(true);
        expect(bandsFillBox({width: 895, height: 788}, natural, 'none')).toBe(true);
    });

    it('refuses a cover or contain box of another shape: the bands are not where the shares say', () => {
        expect(bandsFillBox({width: 300, height: 300}, natural, 'cover')).toBe(false);
        expect(bandsFillBox({width: 300, height: 300}, natural, 'contain')).toBe(false);
    });

    it('refuses a box or image with no size', () => {
        expect(bandsFillBox({width: 0, height: 0}, natural, 'cover')).toBe(false);
        expect(bandsFillBox({width: 300, height: 300}, {width: 0, height: 0}, 'cover')).toBe(false);
    });
});
