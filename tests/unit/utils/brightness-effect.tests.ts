import {
    DARK_CANVAS,
    DARK_ENOUGH,
    MIN_DROP,
    WHITE,
    compositeLayers,
    isThemeRedundant,
    meanLuminance,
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
