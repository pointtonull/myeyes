import {m} from 'malevic';

// Stroke icons for the Advanced Tweaks page (src/ui/assets/images/myeyes/glyphs).
// Drawn with `currentColor` and applied as a CSS mask (theme/page/glyph.less),
// so each place can tint them; <img> would render them black.
export type GlyphName = (
    'adjustments' | 'back' | 'chevron-down' | 'chevron-up' | 'colors' |
    'dropper' | 'font' | 'layers' | 'mode' | 'plus' | 'reset' | 'scheme'
);
// (Brightness, contrast, saturation and sepia are not glyphs: both pages use
// the kit's coloured icons for them, see controls/theme-control.tsx.)

export function Glyph(props: {name: GlyphName; class?: string}) {
    return (
        <span
            class={['me-glyph', `me-glyph--${props.name}`, props.class]}
            aria-hidden="true"
        />
    );
}
