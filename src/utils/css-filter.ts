/**
 * Reading a computed `filter` — pure, no browser APIs (tests: tests/unit/utils/css-filter.tests.ts).
 *
 * Why it exists: another extension's dark theme (Stylus' "Dark Google Calendar")
 * can darken a page by inverting the root: `html { filter: invert(90%) hue-rotate(180deg) }`.
 * Computed background colours do not reflect an ancestor's filter, so everything
 * that reads them (the Auto brightness probe, AI Enhance's offender and its
 * generated fixes) sees a dark page that is painted bright, and any colour
 * fix is inverted along with the rest.
 */

/** A net inversion from here up turns a page's own colours into their opposite on screen. */
export const MOSTLY_INVERTED = 0.5;

/** How much one computed `filter` value inverts, 0..1. Firefox serialises `invert(90%)` as `invert(0.9)`; both forms are read. */
export function invertAmount(filter: string | null | undefined): number {
    if (!filter || filter === 'none') {
        return 0;
    }
    let net = 0;
    for (const m of filter.matchAll(/invert\(\s*([^)]*?)\s*\)/gi)) {
        const raw = m[1];
        const value = raw === '' ? 1 : raw.endsWith('%') ? parseFloat(raw) / 100 : parseFloat(raw);
        if (Number.isFinite(value)) {
            net = composeInvert(net, Math.min(1, Math.max(0, value)));
        }
    }
    return net;
}

/** Two inversions in a row: `c → c + a − 2ac`, so 0.9 twice is 0.18 (the second mostly undoes the first). */
export function composeInvert(a: number, b: number): number {
    return a + b - 2 * a * b;
}

export interface InvertingAncestor {
    /** Index into the chain (0 = the outermost element given). */
    index: number;
    /** The element's own invert amount. */
    amount: number;
    /** What the whole chain inverts, counting every element. */
    net: number;
}

/** Net inversion of a chain of filters, outermost first. */
export function netInvert(filters: Array<string | null | undefined>): number {
    return filters.reduce<number>((net, f) => composeInvert(net, invertAmount(f)), 0);
}

/**
 * The element to cancel when the chain (root first … the painted element last)
 * ends up mostly inverted: the outermost one that inverts at least half. Null
 * when nothing inverts, or something counter-inverts (an `img` another
 * extension filters back is a net of ~0.1, not an inverted page).
 */
export function invertingAncestor(filters: Array<string | null | undefined>): InvertingAncestor | null {
    const net = netInvert(filters);
    if (net < MOSTLY_INVERTED) {
        return null;
    }
    const index = filters.findIndex((f) => invertAmount(f) >= MOSTLY_INVERTED);
    return index < 0 ? null : {index, amount: invertAmount(filters[index]), net};
}
