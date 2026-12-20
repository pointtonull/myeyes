import {parseColorWithCache} from '../../utils/color';
import {getParenthesesRange} from '../../utils/text';
import {splitTopLevel} from '../../utils/usercss';

/**
 * MyEyes!: a fade from the element's own colour to nothing is the surface showing through.
 *
 * ChatGPT fades its chat header with `linear-gradient(currentColor 24%, ..., transparent)` on an empty
 * element whose `color` is the surface colour. The theme maps `color` as text, so white stays light and the
 * fade painted a bright band on the dark page. In such a fade `currentColor` is a background, and the
 * theme paints it as it paints a white stop.
 *
 * Only a soft fade along one axis, from `currentColor` to fully transparent, is one. Everywhere else
 * `currentColor` is ink and stays: underlines and dividers (`currentColor, currentColor`, `transparent,
 * currentColor, transparent`), chevrons and highlighter strokes (diagonals, hard edges), text filled with
 * a gradient. See adr/0011-current-color-fade.md.
 */

/** `ink` is the plain `currentColor`, `mix` a see-through `color-mix` of it, `clear` fully transparent. */
type Paint = 'ink' | 'mix' | 'clear';

interface Stop {
    paint: Paint;
    positions: string[];
}

const LINEAR = /^(?:-webkit-)?linear-gradient$/;
/** No direction, a side or a right angle (with or without `in <colour space>`); a diagonal draws a shape. */
const AXIS = /^(?:(?:to\s+)?(?:top|bottom|left|right)|-?(?:0|90|180|270)deg|0?\.(?:25|5|75)turn)?\s*(?:\bin\s+[a-z0-9-]+(?:\s+[a-z]+\s+hue)?)?$/i;
const HINT = /^(?:-?[\d.]+(?:%|[a-z]+)?|calc\(.*\))$/i;
const PERCENTAGE = /(^|\s)-?[\d.]+%(?=\s|$)/g;
const ZERO = /^0(?:%|px)?$/;
const SMALL_UNITS = /^(-?[\d.]+)(%|px)$/;

function isClear(color: string): boolean {
    return parseColorWithCache(color)?.a === 0;
}

function paintOf(color: string): Paint | null {
    if (color === 'currentcolor') {
        return 'ink';
    }
    if (color.startsWith('color-mix(')) {
        const sides = splitTopLevel(color.slice('color-mix('.length, -1), ',');
        // The colour space is optional: a browser may drop the default one when it writes the rule back
        if (sides[0]?.startsWith('in ')) {
            sides.shift();
        }
        const bare = sides.map((side) => side.replace(PERCENTAGE, '').trim());
        return bare.length === 2 && bare.includes('currentcolor') && bare.some(isClear) ? 'mix' : null;
    }
    return isClear(color) ? 'clear' : null;
}

/** The colour stops of `args`, or null when one of them is anything else than the element's colour or nothing. */
function parseStops(args: string[]): Stop[] | null {
    const stops: Stop[] = [];
    for (const arg of args) {
        if (HINT.test(arg)) {
            continue;
        }
        const end = /^[a-z-]+\(/.test(arg) ? getParenthesesRange(arg)?.end : arg.search(/ |$/);
        const paint = end === undefined ? null : paintOf(arg.slice(0, end));
        if (!paint) {
            return null;
        }
        stops.push({paint, positions: splitTopLevel(arg.slice(end), ' ')});
    }
    return stops;
}

/** Whether the colour changes at one point, which draws an edge or a line rather than a fade. */
function isHardEdge(before: Stop, after: Stop): boolean {
    const from = before.positions[before.positions.length - 1];
    const to = after.positions[0];
    if (before.paint === after.paint || to === undefined) {
        return false;
    }
    // A position below an earlier one is raised to it: `currentColor 50%, transparent 0`
    if (from === to || ZERO.test(to)) {
        return true;
    }
    const a = from?.match(SMALL_UNITS);
    const b = to.match(SMALL_UNITS);
    // One pixel or percent is the smoothing of a drawn edge
    return Boolean(a && b && a[2] === b[2] && Number(b[1]) - Number(a[1]) <= 1);
}

function fillsText(style: CSSStyleDeclaration): boolean {
    const clip = style.getPropertyValue('background-clip') || style.getPropertyValue('-webkit-background-clip');
    return clip.includes('text') || style.getPropertyValue('-webkit-text-fill-color') === 'transparent';
}

/** Whether `typeGradient(args)`, declared in `style`, fades the element's colour into nothing. */
export function isSurfaceFade(typeGradient: string, args: string, style: CSSStyleDeclaration): boolean {
    const value = args.toLowerCase().replace(/\s+/g, ' ');
    if (!LINEAR.test(typeGradient) || !value.includes('currentcolor') || fillsText(style)) {
        return false;
    }
    const parts = splitTopLevel(value, ',');
    if (parts.length > 0 && AXIS.test(parts[0])) {
        parts.shift();
    }
    // A first part that is neither along an axis nor a stop (a diagonal) fails here
    const stops = parseStops(parts);
    if (!stops || stops.length < 2) {
        return false;
    }
    const first = stops[0].paint;
    const last = stops[stops.length - 1].paint;
    return (first === 'clear') !== (last === 'clear') && !stops.some((stop, i) => i > 0 && isHardEdge(stops[i - 1], stop));
}

export function paintFade(args: string, surface: string): string {
    return args.replace(/currentcolor/gi, () => surface);
}
