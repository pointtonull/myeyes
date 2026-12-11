import {
    DARK_CANVAS,
    DARK_ENOUGH,
    MIN_DROP,
    WHITE,
    compositeLayers,
    coverShare,
    invertColor,
    isThemeRedundant,
    meanLuminance,
    meanLuminanceBlended,
    usesDarkCanvas,
} from '../../../src/utils/brightness-effect';
import type {Layer} from '../../../src/utils/brightness-effect';
import type {RGBAImage} from '../../../src/utils/glare-metric';

type Color = [number, number, number];

/** A grid of cells, each a flat colour (what inject/brightness-probe builds). */
function grid(cells: Color[]): RGBAImage {
    const data = new Uint8ClampedArray(cells.length * 4);
    cells.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
    return {width: cells.length, height: 1, data};
}

const fill = (count: number, color: Color) => Array.from({length: count}, () => color);

// Google Calendar's dark theme, and the pastel of one of its event chips
const CALENDAR_DARK: Color = [19, 19, 20];
const DR_DARK: Color = [24, 26, 27]; // the dynamic theme's background
const PASTEL_CHIP: Color = [168, 199, 250];

describe('compositeLayers', () => {
    it('paints over the backdrop when nothing is opaque', () => {
        expect(compositeLayers([])).toEqual(WHITE);
        expect(compositeLayers([], DARK_CANVAS)).toEqual(DARK_CANVAS);
        expect(compositeLayers([{r: 0, g: 0, b: 0, a: 0}])).toEqual(WHITE);
    });

    it('lets an opaque layer hide everything under it', () => {
        const layers: Layer[] = [
            {r: 10, g: 20, b: 30, a: 1},
            {r: 255, g: 0, b: 0, a: 1},
        ];
        expect(compositeLayers(layers)).toEqual({r: 10, g: 20, b: 30});
    });

    it('blends translucent layers from the bottom up', () => {
        // 50% black over white = grey; 50% white over that = lighter grey
        const layers: Layer[] = [
            {r: 255, g: 255, b: 255, a: 0.5},
            {r: 0, g: 0, b: 0, a: 0.5},
        ];
        // top first: white 50% sits on top of black 50% which sits on the white backdrop
        expect(compositeLayers(layers)).toEqual({r: 191, g: 191, b: 191});
        expect(compositeLayers([{r: 0, g: 0, b: 0, a: 0.5}])).toEqual({r: 128, g: 128, b: 128});
    });
});

describe('invertColor', () => {
    it('is what filter: invert(amount) paints, per channel', () => {
        expect(invertColor(WHITE, 1)).toEqual({r: 0, g: 0, b: 0});
        expect(invertColor({r: 0, g: 100, b: 255}, 1)).toEqual({r: 255, g: 155, b: 0});
        // Stylus' invert(90%) on white leaves a dark grey (25.5; Firefox paints a white page under it as 25)
        expect(invertColor(WHITE, 0.9)).toEqual({r: 26, g: 26, b: 26});
        expect(invertColor(DARK_CANVAS, 0)).toEqual(DARK_CANVAS);
    });

    it('leaves mid grey where it is and keeps alpha, clamping the amount', () => {
        expect(invertColor({r: 127.5, g: 127.5, b: 127.5, a: 0.4}, 0.7)).toEqual({r: 128, g: 128, b: 128, a: 0.4});
        expect(invertColor(WHITE, 3)).toEqual({r: 0, g: 0, b: 0});
        expect(invertColor(WHITE, -1)).toEqual(WHITE);
    });

    it('inverting every layer then compositing equals compositing then inverting', () => {
        const layers: Layer[] = [
            {r: 200, g: 40, b: 90, a: 0.3},
            {r: 20, g: 220, b: 60, a: 0.5},
            {r: 255, g: 255, b: 255, a: 1},
        ];
        const amount = 0.9;
        const viaLayers = compositeLayers(layers.map((l) => invertColor(l, amount)), invertColor(WHITE, amount));
        const viaResult = invertColor(compositeLayers(layers, WHITE), amount);
        for (const channel of ['r', 'g', 'b'] as const) {
            expect(Math.abs(viaLayers[channel] - viaResult[channel])).toBeLessThanOrEqual(1);
        }
    });
});

describe('a page another extension inverts (Stylus: html { filter: invert(90%) hue-rotate(180deg) })', () => {
    const luminanceOf = (cells: Color[], amount: number) =>
        meanLuminance(grid(cells.map(([r, g, b]) => {
            const c = invertColor({r, g, b}, amount);
            return [c.r, c.g, c.b] as Color;
        })));

    it('a white page paints dark, so the theme is not needed', () => {
        const white = fill(100, [255, 255, 255]);
        expect(isThemeRedundant(meanLuminance(grid(white)), null)).toBe(false); // read as computed: kept, the old mistake
        expect(isThemeRedundant(luminanceOf(white, 0.9), null)).toBe(true);
    });

    it('a dark page paints light, so Auto no longer skips it', () => {
        const dark = fill(100, CALENDAR_DARK);
        expect(isThemeRedundant(meanLuminance(grid(dark)), null)).toBe(true); // read as computed: skipped, the old mistake
        expect(isThemeRedundant(luminanceOf(dark, 0.9), null)).toBe(false);
    });

    it('the theme only makes it brighter on screen, which is not a drop', () => {
        const before = luminanceOf(fill(100, [255, 255, 255]), 0.9);
        const after = luminanceOf(fill(100, DR_DARK), 0.9); // the theme darkens the computed colours, the filter flips them
        expect(after).toBeGreaterThan(before);
        expect(isThemeRedundant(before, after)).toBe(true);
    });
});

describe('usesDarkCanvas', () => {
    it('is dark for a dark-only scheme, follows the system for "light dark"', () => {
        expect(usesDarkCanvas('normal', true)).toBe(false);
        expect(usesDarkCanvas('light', true)).toBe(false);
        expect(usesDarkCanvas('dark', false)).toBe(true);
        expect(usesDarkCanvas('only dark', false)).toBe(true);
        expect(usesDarkCanvas('light dark', true)).toBe(true);
        expect(usesDarkCanvas('light dark', false)).toBe(false);
    });
});

describe('meanLuminance', () => {
    it('is 1 for white and 0 for black, in linear light', () => {
        expect(meanLuminance(grid(fill(10, [255, 255, 255])))).toBeCloseTo(1, 5);
        expect(meanLuminance(grid(fill(10, [0, 0, 0])))).toBeCloseTo(0, 5);
        // sRGB 128 emits ~21.6% of white's light, not 50%
        expect(meanLuminance(grid(fill(10, [128, 128, 128])))).toBeCloseTo(0.216, 2);
    });

    it('is area-weighted: a few light cells barely move a dark page', () => {
        const calendar = grid([...fill(95, CALENDAR_DARK), ...fill(5, PASTEL_CHIP)]);
        expect(meanLuminance(calendar)).toBeLessThan(DARK_ENOUGH);
        const half = grid([...fill(50, CALENDAR_DARK), ...fill(50, [255, 255, 255])]);
        expect(meanLuminance(half)).toBeGreaterThan(0.4);
    });
});

describe('meanLuminanceBlended', () => {
    const blended = (base: Color[], over: Color[], share: number[]) => meanLuminanceBlended(grid(base), grid(over), share);

    it('is the plain mean when nothing is unreadable, and the over colour when all of it is', () => {
        const cells = [CALENDAR_DARK, PASTEL_CHIP, DR_DARK];
        expect(blended(cells, fill(3, [255, 255, 255]), [0, 0, 0])).toBeCloseTo(meanLuminance(grid(cells)), 6);
        expect(blended(cells, fill(3, [255, 255, 255]), [1, 1, 1])).toBeCloseTo(1, 6);
        expect(blended(cells, fill(3, [0, 0, 0]), [1, 1, 1])).toBeCloseTo(0, 6);
    });

    it('mixes in linear light: 30% white on a dark cell is about 0.30, not the 0.10 of mixed sRGB bytes', () => {
        const y = blended([CALENDAR_DARK], [[255, 255, 255]], [0.3]);
        expect(y).toBeGreaterThan(0.3);
        expect(y).toBeLessThan(0.32);
        // the byte mix (what averaging the colours first would give) is far too dark
        const bytes = Math.round(0.3 * 255 + 0.7 * CALENDAR_DARK[0]);
        expect(meanLuminance(grid([[bytes, bytes, bytes]]))).toBeLessThan(0.12);
    });

    it('lets small icons through on a dark page: the whole cell counted white would not', () => {
        // 16 icons of 6% of a cell on a 160-cell dark page with chips
        const base = [...fill(154, CALENDAR_DARK), ...fill(6, PASTEL_CHIP)];
        const over = fill(160, [255, 255, 255] as Color);
        const shares = (icon: number) => [...Array<number>(16).fill(icon), ...Array<number>(144).fill(0)];
        const wholeCells = blended(base, over, shares(1));
        const weighted = blended(base, over, shares(0.06));
        expect(isThemeRedundant(wholeCells, null)).toBe(false);
        expect(isThemeRedundant(weighted, null)).toBe(true);
    });

    it('counts a share that is not a number, or negative, as the whole cell, and one above 1 as 1', () => {
        expect(blended([CALENDAR_DARK], [[255, 255, 255]], [NaN])).toBeCloseTo(1, 6);
        expect(blended([CALENDAR_DARK], [[255, 255, 255]], [-0.5])).toBeCloseTo(1, 6);
        expect(blended([CALENDAR_DARK], [[255, 255, 255]], [7])).toBeCloseTo(1, 6);
    });
});

describe('coverShare', () => {
    const cell = {left: 100, top: 50, right: 200, bottom: 150}; // 100 x 100

    it('is the part of the cell the box covers', () => {
        expect(coverShare({left: 130, top: 80, right: 150, bottom: 100}, cell)).toBeCloseTo(0.04, 6); // a 20 x 20 icon
        expect(coverShare({left: 150, top: 50, right: 400, bottom: 150}, cell)).toBeCloseTo(0.5, 6); // half, the box goes on
        expect(coverShare({left: 0, top: 0, right: 1000, bottom: 1000}, cell)).toBe(1); // a hero picture
    });

    it('counts a box that is empty, misses the cell or is not a number as the whole cell', () => {
        expect(coverShare({left: 150, top: 100, right: 150, bottom: 120}, cell)).toBe(1);
        expect(coverShare({left: 300, top: 300, right: 340, bottom: 340}, cell)).toBe(1);
        expect(coverShare({left: NaN, top: 0, right: 10, bottom: 10}, cell)).toBe(1);
        expect(coverShare({left: 120, top: 60, right: 140, bottom: 80}, {left: 0, top: 0, right: 0, bottom: 0})).toBe(1);
        // a box above and to the left of the cell: two negative overlaps must not multiply into a positive share
        expect(coverShare({left: 10, top: 10, right: 20, bottom: 20}, cell)).toBe(1);
    });
});

describe('isThemeRedundant', () => {
    const Y = (cells: Color[]) => meanLuminance(grid(cells));

    it('keeps the theme on a white page', () => {
        expect(isThemeRedundant(Y(fill(100, [255, 255, 255])), Y(fill(100, DR_DARK)))).toBe(false);
    });

    it('keeps the theme on a mostly light page with a dark header', () => {
        const page = [...fill(10, CALENDAR_DARK), ...fill(90, [250, 250, 250] as Color)];
        expect(isThemeRedundant(Y(page), Y(fill(100, DR_DARK)))).toBe(false);
    });

    it('drops the theme on a page that is dark by itself (the theme changes nothing)', () => {
        const before = Y(fill(100, CALENDAR_DARK));
        const after = Y(fill(100, DR_DARK));
        expect(Math.abs(before - after)).toBeLessThan(MIN_DROP);
        expect(isThemeRedundant(before, after)).toBe(true);
    });

    it('drops it even with pastel chips on a dark page (the 16-point detector said light)', () => {
        const before = Y([...fill(94, CALENDAR_DARK), ...fill(6, PASTEL_CHIP)]);
        expect(isThemeRedundant(before, Y(fill(100, DR_DARK)))).toBe(true);
    });

    it('keeps it for a page that is only dim, not dark (the theme would still help)', () => {
        const dim = Y(fill(100, [128, 128, 128])); // #808080
        expect(dim).toBeGreaterThan(DARK_ENOUGH);
        expect(isThemeRedundant(dim, Y(fill(100, DR_DARK)))).toBe(false);
    });

    it('cannot be talked away by an unfinished theme: a bright "before" always keeps it', () => {
        // the "after" of a theme that has not painted yet looks as bright as the page
        expect(isThemeRedundant(1, 1)).toBe(false);
        expect(isThemeRedundant(0.5, 0.5)).toBe(false);
    });

    it('decides on a dark "before" alone when the "after" cannot be measured', () => {
        expect(isThemeRedundant(0.01, null)).toBe(true);
        expect(isThemeRedundant(DARK_ENOUGH, null)).toBe(true);
        expect(isThemeRedundant(DARK_ENOUGH + 0.01, null)).toBe(false);
    });

    it('keeps the theme when it still lowers the brightness considerably', () => {
        // before is at the edge of dark, the theme takes off more than MIN_DROP
        expect(isThemeRedundant(DARK_ENOUGH, DARK_ENOUGH - MIN_DROP - 0.001)).toBe(false);
        expect(isThemeRedundant(DARK_ENOUGH, DARK_ENOUGH - MIN_DROP + 0.001)).toBe(true);
    });

    it('treats a theme that makes a dark page brighter as redundant too', () => {
        expect(isThemeRedundant(0.01, 0.02)).toBe(true);
    });
});
