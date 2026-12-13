import {parseColorWithCache} from '../utils/color';
import {DARK_CANVAS, WHITE, compositeLayers, coverShare, invertColor, meanLuminanceBlended, usesDarkCanvas} from '../utils/brightness-effect';
import type {Layer, RGB, Rect} from '../utils/brightness-effect';
import {MOSTLY_INVERTED, composeInvert, invertAmount, netInvert} from '../utils/css-filter';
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
 * opaque covers, and colours that do not parse. Such an element weighs the
 * share of the cell its box covers, not the whole cell: an avatar or an icon
 * button is a few percent of a cell, a hero picture or a gradient on a wrapper
 * all of it. The rest of the cell is what is stacked under the element.
 *
 * Computed colours ignore a `filter` on the element or an ancestor, and another extension's dark
 * theme (Stylus: `html { filter: invert(90%) hue-rotate(180deg) }`) paints a light page dark and a
 * dark page light that way. So each readable layer is inverted by what its own and its ancestors'
 * filters invert (css-filter), and the canvas by the root's: a root filter inverts the whole canvas,
 * the default white included (checked in Firefox, headless screenshots). The stand-in for what
 * cannot be read is not inverted: it is an assumption about the pixels, not a computed colour.
 */

const COLS = 16;
const ROWS = 10;
const MEDIA = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'EMBED', 'OBJECT']);

/**
 * Whether the page's root or body inverts what the page paints, by a filter that is not the
 * theme's (call it with the theme's sheets off): then computed colours say the opposite of the
 * screen, so the explicit "dark" signals (`color-scheme`, a `dark` class) and the strict
 * colour test describe the page without the filter and cannot decide.
 */
export function pageIsInverted(): boolean {
    const rootFilter = getComputedStyle(document.documentElement).filter;
    const bodyFilter = document.body ? getComputedStyle(document.body).filter : 'none';
    return Math.max(netInvert([rootFilter]), netInvert([rootFilter, bodyFilter])) >= MOSTLY_INVERTED;
}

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
    const root = document.documentElement;
    const rootStyle = getComputedStyle(root);
    const styles = new Map<Element, CSSStyleDeclaration>();
    const styleOf = (el: Element) => {
        let style = styles.get(el);
        if (!style) {
            style = getComputedStyle(el);
            styles.set(el, style);
        }
        return style;
    };
    // what the filters of an element and all its ancestors invert together, 0..1 (0 for nearly every page)
    const nets = new Map<Element, number>();
    const invertedBy = (el: Element) => {
        const path: Element[] = [];
        let net = 0;
        for (let e: Element | null = el; e; e = e.parentElement) {
            const known = nets.get(e);
            if (known !== undefined) {
                net = known;
                break;
            }
            path.push(e);
        }
        for (let i = path.length - 1; i >= 0; i--) {
            net = composeInvert(net, invertAmount(styleOf(path[i]).filter));
            nets.set(path[i], net);
        }
        return net;
    };
    const backdrop = invertColor(usesDarkCanvas(rootStyle.colorScheme, isSystemDarkModeEnabled()) ? DARK_CANVAS : WHITE, invertedBy(root));
    const rects = new Map<Element, DOMRect>();
    const rectOf = (el: Element) => {
        let rect = rects.get(el);
        if (!rect) {
            rect = el.getBoundingClientRect();
            rects.set(el, rect);
        }
        return rect;
    };

    const cells = COLS * ROWS;
    const base = new Uint8ClampedArray(cells * 4); // each cell without what cannot be read
    const over = new Uint8ClampedArray(cells * 4); // what the unreadable part of each cell counts as
    const share = new Float32Array(cells); // how much of each cell that part is
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
            const cell: Rect = {
                left: col * width / COLS,
                right: (col + 1) * width / COLS,
                top: row * height / ROWS,
                bottom: (row + 1) * height / ROWS,
            };
            const x = Math.min(width - 1, Math.floor((col + 0.5) * width / COLS));
            const y = Math.min(height - 1, Math.floor((row + 0.5) * height / ROWS));
            const layers: Layer[] = [];
            let covered = 0; // how opaque the layers collected so far are
            let above: Layer[] | null = null; // the layers on top of the first unreadable element
            let unreadable: RGB = WHITE;
            let unreadableShare = 0;
            // An element whose look cannot be read: it takes its share of the cell, the rest of the
            // cell is what is under it. Shares add up (capped at the cell): nested or overlapping
            // boxes all contain the centre, and the sum is the cautious side. The page's root and
            // body paint the whole canvas whatever their box is.
            const markUnreadable = (el: Element, color: RGB) => {
                above ??= layers.slice();
                if (unreadableShare === 0 || color === WHITE) {
                    unreadable = color;
                }
                unreadableShare = el === root || el === document.body ? 1 : Math.min(1, unreadableShare + coverShare(rectOf(el), cell));
            };
            for (const el of document.elementsFromPoint(x, y)) {
                if (MEDIA.has(el.tagName)) {
                    markUnreadable(el, mediaColor);
                } else {
                    const style = styleOf(el);
                    const parsed = parseColorWithCache(style.backgroundColor);
                    if (!parsed) {
                        markUnreadable(el, WHITE);
                    } else {
                        const color = invertColor(parsed, invertedBy(el));
                        const alpha = (color.a ?? 1) * (parseFloat(style.opacity) || 0);
                        const total = covered + (1 - covered) * alpha;
                        if (style.backgroundImage !== 'none' && total < 0.99) {
                            // the image paints over this element's colour; outside its box neither is there
                            markUnreadable(el, WHITE);
                        } else if (alpha > 0) {
                            layers.push({r: color.r, g: color.g, b: color.b, a: alpha});
                            covered = total;
                        }
                    }
                }
                if (covered >= 0.99 || unreadableShare >= 1) {
                    break;
                }
            }
            const p = (row * COLS + col) * 4;
            const rest = compositeLayers(layers, backdrop);
            base[p] = rest.r;
            base[p + 1] = rest.g;
            base[p + 2] = rest.b;
            base[p + 3] = 255;
            const top = unreadableShare > 0 ? compositeLayers(above ?? [], unreadable) : unreadable;
            over[p] = top.r;
            over[p + 1] = top.g;
            over[p + 2] = top.b;
            over[p + 3] = 255;
            share[row * COLS + col] = unreadableShare;
        }
    }
    return meanLuminanceBlended({width: COLS, height: ROWS, data: base}, {width: COLS, height: ROWS, data: over}, share);
}
