import type {Theme} from '../../definitions';
import {parseColorWithCache, rgbToHSL} from '../../utils/color';

/**
 * MyEyes!: keep the fill of a checked control visible on the dark page.
 *
 * A custom radio draws its dot, a checkbox its fill and a switch its track with the brand colour in a
 * "checked" rule. Brand colours are often very dark (Ashby's #020A47), and the dark background mapping
 * keeps a dark colour dark, so the dot came out at about 1.05:1 on the page while the ring around it,
 * which goes through the border mapping, was lifted: dark over dark. On the light page the same dot was
 * ink on a light surface; a mark has to stay ink, a panel can stay dark.
 *
 * Only a checked-state selector says "this is a mark" (a rule has no size we can trust), so only those
 * rules are lifted, and only chromatic colours: a neutral checked fill (a white selected segment)
 * is a surface and must not become a grey slab. The lift is the CSS relative colour syntax, so it
 * works the same on a variable (`var(--darkreader-bg--x)`) as on a plain colour, in OKLCH: keep the hue and
 * the chroma, raise the lightness to WCAG 1.4.11's 3:1 against the page background.
 */

/** WCAG 1.4.11: the parts of a control that show its state against the page. */
export const CHECKED_FILL_MIN_CONTRAST = 3;
/** The OKLCH chroma at which a colour counts as chromatic; below it the lift fades out (a grey is untouched). */
export const CHECKED_FILL_CHROMA = 0.05;
/** OKLCH lightness never goes above this: the mark is lifted off the page, not turned white. */
const MAX_FLOOR = 0.9;
/**
 * A saturated blue has less luminance than a grey of the same OKLCH lightness, so the lightness that gives
 * 3:1 for a grey falls short for blue; this is measured, not guessed (tools/control_live_check.py).
 */
const BLUE_MARGIN = 0.04;

const NEGATION = /:not\((?:[^()]|\([^()]*\))*\)/g;
const UNCHECKED_ATTRIBUTE = /\[[^\]]*checked[^\]]*=\s*["']?(?:false|unchecked|off)["']?[^\]]*\]/gi;

/**
 * Whether a selector is about the checked state of a control: `:checked`, `.checked`, `.is-checked`,
 * `._checked_132c8_90` (a CSS-module hash), `[aria-checked="true"]`, `[data-state=checked]`,
 * `.mat-radio-checked`. Not `:not(:checked)`, `.unchecked`, `[aria-checked="false"]`.
 */
export function isCheckedStateSelector(selector: string): boolean {
    const positive = selector.replace(NEGATION, '').replace(UNCHECKED_ATTRIBUTE, '');
    return /(?<!un)checked/i.test(positive);
}

/** A source colour lighter than this (HSL) was a surface in the light theme (a pale selected card), not a mark. */
const MAX_MARK_SOURCE_LIGHTNESS = 0.75;
/** A translucent source is an overlay tint, not a mark. */
const MIN_MARK_SOURCE_ALPHA = 0.5;

/**
 * Whether the colour the page wrote for a checked fill is a mark: opaque, and not pale. A mark was ink on the
 * light page, a pale tint was a surface, and a surface must stay as dark as the engine makes it or a big card
 * would turn into a bright slab. An unresolvable source (`currentcolor`, an unknown variable) is not lifted.
 */
export function isMarkSourceColor(source: string | null): boolean {
    const rgb = source ? parseColorWithCache(source) : null;
    if (!rgb) {
        return false;
    }
    return (rgb.a ?? 1) >= MIN_MARK_SOURCE_ALPHA && rgbToHSL(rgb).l < MAX_MARK_SOURCE_LIGHTNESS;
}

function linear(channel: number): number {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** The OKLCH lightness a chromatic colour needs to reach `CHECKED_FILL_MIN_CONTRAST` against a page background. */
export function checkedFillFloor(page: {r: number; g: number; b: number}): number {
    const poleY = 0.2126 * linear(page.r) + 0.7152 * linear(page.g) + 0.0722 * linear(page.b);
    const targetY = CHECKED_FILL_MIN_CONTRAST * (poleY + 0.05) - 0.05;
    return Math.min(MAX_FLOOR, Math.cbrt(targetY) + BLUE_MARGIN);
}

/** `modified` (a CSS colour or `var(...)`) with its OKLCH lightness raised to `floor` when it is chromatic. */
export function liftToFloor(modified: string, floor: number): string {
    const fade = `min(1, c / ${CHECKED_FILL_CHROMA})`;
    return `oklch(from ${modified} max(l, calc(${floor.toFixed(3)} * ${fade})) c h)`;
}

let relativeColorSupported: boolean | null = null;

function isRelativeColorSupported(): boolean {
    if (relativeColorSupported === null) {
        // The exact shape that is emitted, not a simpler one: a browser that parses `oklch(from red l c h)` but
        // not the max()/calc()/min() inside it would make the declaration invalid at computed-value time
        // and the dot would fall back to transparent.
        relativeColorSupported = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' &&
            CSS.supports('color', liftToFloor('red', 0.5));
    }
    return relativeColorSupported;
}

/** What `getModifiableCSSDeclaration` puts around a checked rule's `background-color`. Dark scheme only. */
export function liftCheckedFill(modified: string, theme: Theme): string {
    if (theme.mode !== 1 || !isRelativeColorSupported()) {
        return modified;
    }
    const page = parseColorWithCache(theme.darkSchemeBackgroundColor);
    if (!page) {
        return modified;
    }
    return liftToFloor(modified, checkedFillFloor(page));
}
