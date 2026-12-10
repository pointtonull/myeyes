import {parseColorWithCache} from '../utils/color';
import {DARK_CANVAS, WHITE, compositeLayers, meanLuminance, usesDarkCanvas} from '../utils/brightness-effect';
import type {Layer, RGB} from '../utils/brightness-effect';
import {isSystemDarkModeEnabled} from '../utils/media-query';

/**
 * MyEyes! brightness probe: is the page dark without the theme, and does the
 * theme change much? The judging is in utils/brightness-effect (pure); this
 * only reads the page: a grid over the viewport, each cell's background
 * composited from everything stacked under its centre (computed styles, so
 * nothing needs to be painted).
 *
 * What computed styles cannot show counts as white (the cautious side): media
 * (img, video, canvas, iframe…), background images and gradients that nothing
 * opaque covers, and colours that do not parse.
 */

const COLS = 16;
const ROWS = 10;
const MEDIA = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'EMBED', 'OBJECT']);

/**
 * Mean linear luminance of the viewport as it is painted right now, 0..1 (1 when unreadable).
 * `mediaColor` is what a cell under a picture, video, canvas or frame counts as (white: the
 * cautious side). The look after `load` of a page judged dark passes black: pictures that arrive
 * late (avatars, thumbnails) are content, not a page that turned light, and must not bring the
 * theme back; a page that really turned light shows it in its backgrounds.
 */
export function sampleViewportBrightness(mediaColor: RGB = WHITE): number {
    const width = Math.max(1, innerWidth);
    const height = Math.max(1, innerHeight);
    const rootStyle = getComputedStyle(document.documentElement);
    const backdrop = usesDarkCanvas(rootStyle.colorScheme, isSystemDarkModeEnabled()) ? DARK_CANVAS : WHITE;
    const styles = new Map<Element, CSSStyleDeclaration>();
    const styleOf = (el: Element) => {
        let style = styles.get(el);
        if (!style) {
            style = getComputedStyle(el);
            styles.set(el, style);
        }
        return style;
    };

    const data = new Uint8ClampedArray(COLS * ROWS * 4);
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
            const x = Math.min(width - 1, Math.floor((col + 0.5) * width / COLS));
            const y = Math.min(height - 1, Math.floor((row + 0.5) * height / ROWS));
            const layers: Layer[] = [];
            let covered = 0; // how opaque the layers collected so far are
            let unreadable: 'media' | 'other' | null = null;
            for (const el of document.elementsFromPoint(x, y)) {
                if (MEDIA.has(el.tagName)) {
                    unreadable = covered < 1 ? 'media' : null;
                    break;
                }
                const style = styleOf(el);
                const color = parseColorWithCache(style.backgroundColor);
                if (!color) {
                    unreadable = 'other';
                    break;
                }
                const alpha = (color.a ?? 1) * (parseFloat(style.opacity) || 0);
                if (alpha > 0) {
                    layers.push({r: color.r, g: color.g, b: color.b, a: alpha});
                    covered += (1 - covered) * alpha;
                }
                if (covered >= 0.99) {
                    break;
                }
                if (style.backgroundImage !== 'none') {
                    unreadable = 'other';
                    break;
                }
            }
            const {r, g, b} = unreadable === 'media' ? mediaColor : unreadable ? WHITE : compositeLayers(layers, backdrop);
            const p = (row * COLS + col) * 4;
            data[p] = r;
            data[p + 1] = g;
            data[p + 2] = b;
            data[p + 3] = 255;
        }
    }
    return meanLuminance({width: COLS, height: ROWS, data});
}
