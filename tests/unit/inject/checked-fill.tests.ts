import {checkedFillFloor, isCheckedStateSelector, isMarkSourceColor, liftToFloor} from '../../../src/inject/dynamic-theme/checked-fill';

describe('Which selectors are about the checked state of a control', () => {
    it('Matches the usual checked-state spellings', () => {
        expect(isCheckedStateSelector('input:checked + .dot')).toBe(true);
        expect(isCheckedStateSelector('.is-checked .knob')).toBe(true);
        expect(isCheckedStateSelector('.mat-radio-checked .inner')).toBe(true);
        expect(isCheckedStateSelector('[aria-checked="true"] .dot')).toBe(true);
        expect(isCheckedStateSelector('[data-state=checked]')).toBe(true);
    });

    it('Matches a CSS-module hashed class (Ashby)', () => {
        expect(isCheckedStateSelector('._checked_132c8_90 ._circle_132c8_77')).toBe(true);
    });

    it('Does not match a negated or unchecked state', () => {
        expect(isCheckedStateSelector('input:not(:checked) + .dot')).toBe(false);
        expect(isCheckedStateSelector('.row:not(.is-checked):hover')).toBe(false);
        expect(isCheckedStateSelector('.unchecked .dot')).toBe(false);
        expect(isCheckedStateSelector('[aria-checked="false"] .dot')).toBe(false);
    });

    it('Does not match a selector that never mentions the state', () => {
        expect(isCheckedStateSelector('.button.primary')).toBe(false);
        expect(isCheckedStateSelector('input[type=radio] + .dot')).toBe(false);
    });
});

describe('Which source colours of a checked fill are marks', () => {
    it('Takes dark and mid brand colours, the fills of a radio dot or a checkbox', () => {
        expect(isMarkSourceColor('#020A47')).toBe(true);
        expect(isMarkSourceColor('#0d6efd')).toBe(true); // Bootstrap blue, HSL l 0.52
        expect(isMarkSourceColor('#1a73e8')).toBe(true); // Material blue
        expect(isMarkSourceColor('rgb(90, 0, 0)')).toBe(true);
    });

    it('Leaves out pale tints, they are surfaces', () => {
        expect(isMarkSourceColor('#e8f0fe')).toBe(false);
        expect(isMarkSourceColor('#e3f2fd')).toBe(false);
        expect(isMarkSourceColor('hsl(210, 80%, 92%)')).toBe(false);
    });

    it('Leaves out translucent tints and colours it cannot read', () => {
        expect(isMarkSourceColor('rgba(13, 110, 253, 0.1)')).toBe(false);
        expect(isMarkSourceColor(null)).toBe(false);
        expect(isMarkSourceColor('currentcolor')).toBe(false);
        expect(isMarkSourceColor('var(--unknown)')).toBe(false);
    });
});

describe('The lightness a checked fill is lifted to', () => {
    it('Reaches 3:1 on the default dark page, by luminance of a neutral grey of that lightness', () => {
        const floor = checkedFillFloor({r: 24, g: 26, b: 27});
        // A neutral grey of this OKLCH lightness is Y = L^3; the blue margin only adds to it.
        const pageY = 0.0102;
        expect((floor ** 3 + 0.05) / (pageY + 0.05)).toBeGreaterThanOrEqual(3);
        expect(floor).toBeGreaterThan(0.5);
        expect(floor).toBeLessThan(0.7);
    });

    it('Rises with a lighter page and never reaches white', () => {
        expect(checkedFillFloor({r: 60, g: 60, b: 60})).toBeGreaterThan(checkedFillFloor({r: 24, g: 26, b: 27}));
        expect(checkedFillFloor({r: 255, g: 255, b: 255})).toBeLessThanOrEqual(0.9);
    });
});

describe('The relative colour that lifts a fill', () => {
    it('Wraps a colour or a variable, keeping chroma and hue', () => {
        expect(liftToFloor('var(--darkreader-bg--p)', 0.547)).toBe('oklch(from var(--darkreader-bg--p) max(l, calc(0.547 * min(1, c / 0.05))) c h)');
        expect(liftToFloor('rgb(2, 8, 57)', 0.5)).toContain('oklch(from rgb(2, 8, 57) ');
    });
});
