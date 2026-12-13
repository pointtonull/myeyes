import {composeInvert, invertAmount, invertingAncestor, netInvert} from '../../../src/utils/css-filter';

describe('invertAmount', () => {
    it('reads the percent and the number form (Firefox serialises 90% as 0.9)', () => {
        expect(invertAmount('invert(90%) hue-rotate(180deg)')).toBeCloseTo(0.9);
        expect(invertAmount('invert(0.9) hue-rotate(180deg)')).toBeCloseTo(0.9);
        expect(invertAmount('invert(1)')).toBe(1);
        expect(invertAmount('invert()')).toBe(1);
        expect(invertAmount('hue-rotate(180deg) invert(100%) brightness(1.1)')).toBe(1);
    });

    it('is 0 without an invert', () => {
        expect(invertAmount('none')).toBe(0);
        expect(invertAmount('')).toBe(0);
        expect(invertAmount(undefined)).toBe(0);
        expect(invertAmount('brightness(70%) contrast(1.05)')).toBe(0);
        expect(invertAmount('url(#dark)')).toBe(0);
    });

    it('composes two inverts in one value and clamps nonsense', () => {
        expect(invertAmount('invert(1) invert(1)')).toBeCloseTo(0);
        expect(invertAmount('invert(2)')).toBe(1);
        expect(invertAmount('invert(abc)')).toBe(0);
    });
});

describe('net inversion', () => {
    it('composes like colour inversion: a counter-inverted child nets about 0.1', () => {
        expect(composeInvert(0.9, 0.9)).toBeCloseTo(0.18);
        expect(composeInvert(0.9, 1)).toBeCloseTo(0.1);
        expect(netInvert(['invert(0.9) hue-rotate(180deg)', 'none', 'invert(1) hue-rotate(180deg)'])).toBeCloseTo(0.1);
        expect(netInvert(['none', 'none'])).toBe(0);
    });
});

describe('invertingAncestor', () => {
    const root = 'invert(0.9) hue-rotate(180deg)';

    it('finds the outermost inverting element of a mostly inverted chain', () => {
        expect(invertingAncestor([root, 'none', 'none'])).toEqual({index: 0, amount: 0.9, net: 0.9});
        expect(invertingAncestor(['none', 'none', root])?.index).toBe(2);
        expect(invertingAncestor([root, 'none', 'invert(0.3)'])?.index).toBe(0);
    });

    it('is null for no inversion, or when something inverts it back', () => {
        expect(invertingAncestor(['none', 'none'])).toBeNull();
        expect(invertingAncestor([])).toBeNull();
        expect(invertingAncestor([root, 'none', 'invert(100%) hue-rotate(180deg)'])).toBeNull();
        expect(invertingAncestor([root, root])).toBeNull();
    });

    it('ignores a mild filter', () => {
        expect(invertingAncestor(['invert(0.3)', 'none'])).toBeNull();
    });
});
