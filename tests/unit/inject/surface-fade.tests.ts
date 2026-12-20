import {isSurfaceFade, paintFade} from '../../../src/inject/dynamic-theme/surface-fade';

function style(declarations: Record<string, string> = {}) {
    return {getPropertyValue: (name: string) => declarations[name] ?? ''} as unknown as CSSStyleDeclaration;
}

const fades = (args: string, type = 'linear-gradient', declarations?: Record<string, string>) =>
    isSurfaceFade(type, args, style(declarations));

describe('MyEyes! surface fade', () => {
    it('knows the fades ChatGPT draws with the surface colour', () => {
        expect(fades('to bottom, currentColor 24%, color-mix(in oklab, currentColor 95%, transparent) 38%, color-mix(in oklab, currentColor 4%, transparent) 90%, transparent')).toBe(true);
        expect(fades('to bottom,currentColor,currentColor 10%,currentColor 30%,currentColor 60%,transparent')).toBe(true);
        expect(fades('to bottom,currentColor,color-mix(in oklab,currentColor 82%,transparent) 10%,transparent')).toBe(true);
    });

    it('takes any spelling of the direction, of nothing and of the first stop', () => {
        expect(fades('currentcolor, transparent')).toBe(true);
        expect(fades('to top, transparent, currentcolor')).toBe(true);
        expect(fades('180deg, currentcolor 0, rgba(0, 0, 0, 0) 48px')).toBe(true);
        expect(fades('to right in oklab, currentcolor 0% 40%, #0000')).toBe(true);
        expect(fades('top, currentcolor, transparent', '-webkit-linear-gradient')).toBe(true);
        expect(fades('\n  to bottom,\n  currentColor,\n  30%,\n  transparent\n')).toBe(true);
        expect(fades('color-mix(in srgb, transparent, 80% currentcolor), transparent')).toBe(true);
        // Firefox writes a rule back without the default colour space
        expect(fades('currentcolor, color-mix(currentcolor 40%, transparent) 50%, transparent')).toBe(true);
    });

    it('leaves currentColor alone where it is ink', () => {
        // underline, soft underline, divider, shimmer
        expect(fades('currentcolor, currentcolor')).toBe(false);
        expect(fades('color-mix(in oklab, currentcolor 60%, transparent), color-mix(in oklab, currentcolor 60%, transparent)')).toBe(false);
        expect(fades('90deg, transparent, currentcolor, transparent')).toBe(false);
        expect(fades('90deg, currentcolor, transparent, currentcolor')).toBe(false);
    });

    it('leaves drawn shapes alone: diagonals and hard edges', () => {
        expect(fades('45deg, transparent 50%, currentcolor 50%')).toBe(false);
        expect(fades('to bottom right, currentcolor, transparent')).toBe(false);
        expect(fades('transparent 60%, currentcolor 60%')).toBe(false);
        expect(fades('to top, currentcolor 1px, transparent 1px')).toBe(false);
        expect(fades('currentcolor 50%, transparent 0')).toBe(false);
        expect(fades('currentcolor, transparent 0')).toBe(false);
        expect(fades('to top, currentcolor 1px, transparent 2px')).toBe(false);
        expect(fades('transparent calc(50% + 1px), currentcolor calc(50% + 1px)')).toBe(false);
    });

    it('leaves gradients with other colours, other shapes and filled text alone', () => {
        expect(fades('currentcolor, red')).toBe(false);
        expect(fades('currentcolor, var(--x), transparent')).toBe(false);
        expect(fades('color-mix(in oklab, currentcolor 50%, white), transparent')).toBe(false);
        expect(fades('black, transparent')).toBe(false);
        expect(fades('currentcolor, transparent', 'radial-gradient')).toBe(false);
        expect(fades('currentcolor, transparent', 'repeating-linear-gradient')).toBe(false);
        expect(fades('currentcolor, transparent', 'linear-gradient', {'background-clip': 'text'})).toBe(false);
        expect(fades('currentcolor, transparent', 'linear-gradient', {'-webkit-text-fill-color': 'transparent'})).toBe(false);
    });

    it('paints every currentColor of a fade and keeps the rest', () => {
        expect(paintFade('to bottom, currentColor 24%, color-mix(in oklab, currentcolor 4%, transparent) 90%, transparent', 'var(--x, #181a1b)'))
            .toBe('to bottom, var(--x, #181a1b) 24%, color-mix(in oklab, var(--x, #181a1b) 4%, transparent) 90%, transparent');
    });
});
