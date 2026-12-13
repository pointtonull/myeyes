import {toLuma} from './glare-metric';
import type {RGBAImage} from './glare-metric';

/**
 * MyEyes! "does the theme change anything?" — pure, no browser APIs
 * (tests: tests/unit/utils/brightness-effect.tests.ts).
 *
 * Auto darkens a page unless it is already dark. The old judge looked at 16
 * points and said "light" as soon as one of them had a light background, so a
 * natively dark page with a few pastel chips on it (Google Calendar's events)
 * was darkened a second time. This judges the whole viewport instead, with the
 * glare metric's own luminance (utils/glare-metric): the page's mean linear
 * luminance (light actually reaching the eyes) measured twice, without the
 * theme and with it. The theme stays unless it changes the total brightness
 * considerably.
 *
 * Nothing bright is ever painted to measure it: the inject side reads computed
 * styles with the theme's sheets switched off and on again inside one task
 * (inject/brightness-probe.ts), so no frame is rendered in between.
 *
 * The decision is deliberately lopsided. Leaving a white page bright costs far
 * more than darkening a page that was dark already, so every doubt keeps the
 * theme: anything the probe cannot read (images, canvas, iframes, colours it
 * cannot parse) counts as white, weighted by the share of its grid cell the
 * element covers (an icon is a small part of a cell, a hero picture all of it),
 * and an "after" that did not finish painting cannot talk the theme away
 * because the "before" has to be dark on its own.
 */

/** Mean linear luminance below which a page is dark by itself (≈ L* 34, #505050). */
export const DARK_ENOUGH = 0.08;
/** The theme must lower the mean luminance by at least this much to be worth keeping. */
export const MIN_DROP = 0.05;

export interface Layer {
    /** 0..255 */
    r: number;
    g: number;
    b: number;
    /** 0..1, straight (not premultiplied) */
    a: number;
}

export interface RGB {
    r: number;
    g: number;
    b: number;
}

export const WHITE: RGB = {r: 255, g: 255, b: 255};
export const BLACK: RGB = {r: 0, g: 0, b: 0};
/** What the browser paints behind a page that asks for a dark colour scheme and sets no background. */
export const DARK_CANVAS: RGB = {r: 28, g: 27, b: 34};

/**
 * What `filter: invert(amount)` paints for a colour: `c + amount·(255 − 2c)` per channel (the
 * shorthand works on sRGB values; `hue-rotate`, usually paired with it, is not modelled, it keeps
 * greys and moves luminance a little for saturated colours). Affine in the colour, so inverting
 * every layer and then compositing gives the same as compositing and then inverting.
 */
export function invertColor<T extends RGB>(color: T, amount: number): T {
    const a = Math.min(1, Math.max(0, amount));
    const flip = (c: number) => Math.round(c + a * (255 - 2 * c));
    return {...color, r: flip(color.r), g: flip(color.g), b: flip(color.b)};
}

/** Composite background layers, given top first, over the canvas behind the page. */
export function compositeLayers(layers: Layer[], backdrop: RGB = WHITE): RGB {
    let {r, g, b} = backdrop;
    for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i];
        r = layer.a * layer.r + (1 - layer.a) * r;
        g = layer.a * layer.g + (1 - layer.a) * g;
        b = layer.a * layer.b + (1 - layer.a) * b;
    }
    return {r: Math.round(r), g: Math.round(g), b: Math.round(b)};
}

/**
 * Whether the page's canvas is dark. `color-scheme` (computed) is "normal", or
 * keywords: "dark" alone is dark; "light dark" follows the system.
 */
export function usesDarkCanvas(colorScheme: string, systemDark: boolean): boolean {
    const words = colorScheme.toLowerCase().split(/\s+/);
    if (!words.includes('dark')) {
        return false;
    }
    return !words.includes('light') || systemDark;
}

/** Mean linear luminance of the image, 0..1 (what the eyes get; text strokes barely count). */
export function meanLuminance(image: RGBAImage): number {
    const {Y} = toLuma(image);
    let sum = 0;
    for (let i = 0; i < Y.length; i++) {
        sum += Y[i];
    }
    return Y.length ? sum / Y.length : 1;
}

/**
 * Mean linear luminance of a grid where each cell is part `over`, part `base`: `share[i]`
 * (0..1) is how much of cell i the `over` colour covers (an icon, an avatar: something the
 * probe cannot read, counted as white or black by the caller). The two are mixed in linear
 * light, the physical area-weighted mean: mixing sRGB bytes first would make a 30% white icon
 * on a dark cell read about three times too dark. A share that is not a number or is negative
 * counts as the whole cell (the cautious side).
 */
export function meanLuminanceBlended(base: RGBAImage, over: RGBAImage, share: ArrayLike<number>): number {
    const under = toLuma(base).Y;
    const above = toLuma(over).Y;
    let sum = 0;
    for (let i = 0; i < under.length; i++) {
        const s = share[i] >= 0 ? Math.min(1, share[i]) : 1;
        sum += (1 - s) * under[i] + s * above[i];
    }
    return under.length ? sum / under.length : 1;
}

export interface Rect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/**
 * How much of `cell` the element box `rect` covers, 0..1. A box that is empty, does not reach
 * the cell or is not a number counts as covering all of it: the cell was picked because the
 * element is under its centre, so a box that says otherwise is not to be trusted.
 */
export function coverShare(rect: Rect, cell: Rect): number {
    const width = Math.min(rect.right, cell.right) - Math.max(rect.left, cell.left);
    const height = Math.min(rect.bottom, cell.bottom) - Math.max(rect.top, cell.top);
    const area = (cell.right - cell.left) * (cell.bottom - cell.top);
    if (!(width > 0 && height > 0 && area > 0)) {
        return 1;
    }
    return Math.min(1, width * height / area);
}

/**
 * True when the theme is not worth applying: the page is dark without it and
 * the theme barely changes the total brightness. `after` is null when it
 * cannot be measured (filter engines invert in the compositor, computed styles
 * do not show it): then the dark "before" decides alone.
 */
export function isThemeRedundant(before: number, after: number | null): boolean {
    if (before > DARK_ENOUGH) {
        return false;
    }
    return after === null || before - after < MIN_DROP;
}
