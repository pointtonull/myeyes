/**
 * MyEyes!: the report's style list (adr/0013): which elements in view are still
 * light or hard to read, and their colors with and without the theme. Pure; the
 * page is read by inject/style-list. Tags and class names only, never page text.
 */
import {parseColorWithCache} from './color';
import type {RGBA} from './color';

/** What an element looks like, with the theme or without it. */
export interface Colors {
    /** Its own background color. */
    background: string;
    /** Its background image. */
    image: string;
    /** Its text color. */
    text: string;
    /** The background color behind its text, null when unknown (a picture, nothing opaque). */
    backdrop: string | null;
}

export interface Sample {
    /** The element and two parents, outermost first: `header.site-nav > a.logo`. */
    selector: string;
    hasText: boolean;
    width: number;
    height: number;
    themed: Colors;
    page: Colors;
}

/** Above this luminance a surface still glares: dark theme backgrounds sit under 0.1. */
const LIGHT = 0.4;
/** Smaller light things (dots, borders, caret) are not what a report is about. */
const LIGHT_SIDE = 24;
/** Text under this contrast is hard to read. */
const READABLE = 3;
const MAX_ENTRIES = 20;
const MAX_CLASSES = 2;
/** Words a developer writes; long digit runs are ids, which may name a person or a record. */
const CLASS_NAME = /^(?!.*\d{4})[A-Za-z_-][\w-]{0,39}$/;

export function selectorPart(tag: string, classes: string[]): string {
    return [tag, ...classes.filter((name) => CLASS_NAME.test(name)).slice(0, MAX_CLASSES)].join('.');
}

function color(value: string | null): RGBA | null {
    return value ? parseColorWithCache(value) : null;
}

function luminance({r, g, b}: RGBA): number {
    const linear = (c: number) => c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrast(a: RGBA, b: RGBA): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}

function isLight(value: string): boolean {
    const rgb = color(value);
    return Boolean(rgb && (rgb.a ?? 1) >= 0.5 && luminance(rgb) > LIGHT);
}

/** A gradient has no one color: any light stop counts. Pictures are not judged. */
function hasLightGradient(image: string): boolean {
    return image.includes('gradient(') && (image.match(/rgba?\([^)]*\)/g) || []).some(isLight);
}

function hex(value: string | null): string {
    const rgb = color(value);
    if (!rgb) {
        return '?';
    }
    const alpha = rgb.a ?? 1;
    if (alpha === 0) {
        return 'none';
    }
    const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
    return `#${two(rgb.r)}${two(rgb.g)}${two(rgb.b)}${alpha < 1 ? two(alpha * 255) : ''}`;
}

/** Where a picture or a gradient sits behind the element; never its address. */
function imageNote(image: string): string {
    if (image.includes('url(')) {
        return ', has a background image';
    }
    return image.includes('gradient(') ? ', has a gradient' : '';
}

function textContrast({text, backdrop}: Colors): number | null {
    const fore = color(text);
    const back = color(backdrop);
    return fore && back && (fore.a ?? 1) > 0 ? contrast(fore, back) : null;
}

interface Entry {
    line: string;
    /** Higher goes first. */
    weight: number;
    count: number;
}

function add(entries: Map<string, Entry>, line: string, weight: number) {
    const known = entries.get(line);
    if (known) {
        known.count++;
        known.weight = Math.max(known.weight, weight);
    } else {
        entries.set(line, {line, weight, count: 1});
    }
}

function section(title: string, entries: Map<string, Entry>): string[] {
    if (entries.size === 0) {
        return [];
    }
    const sorted = [...entries.values()].sort((a, b) => b.weight - a.weight);
    const rest = sorted.length - MAX_ENTRIES;
    return [
        `${title}:`,
        ...sorted.slice(0, MAX_ENTRIES).map(({line, count}) => `  ${line}${count > 1 ? ` (×${count})` : ''}`),
        ...(rest > 0 ? [`  and ${rest} more`] : []),
    ];
}

/** null when nothing in view looks wrong. */
export function styleList(samples: Sample[]): string | null {
    const light = new Map<string, Entry>();
    const faint = new Map<string, Entry>();
    for (const {selector, hasText, width, height, themed, page} of samples) {
        if (width >= LIGHT_SIDE && height >= LIGHT_SIDE && (isLight(themed.background) || hasLightGradient(themed.image))) {
            add(light, `${selector}: background ${hex(themed.background)}, without MyEyes! ${hex(page.background)}${imageNote(themed.image)}`, width * height);
        }
        const now = hasText ? textContrast(themed) : null;
        if (now !== null && now < READABLE) {
            const before = textContrast(page);
            // faint in the page's own colors too: not ours to fix
            if (before === null || before >= READABLE) {
                add(faint, `${selector}: contrast ${now.toFixed(1)}${before === null ? '' : ` (without MyEyes! ${before.toFixed(1)})`}, text ${hex(themed.text)} on ${hex(themed.backdrop)}, without MyEyes! ${hex(page.text)} on ${hex(page.backdrop)}${imageNote(themed.image)}`, -now);
            }
        }
    }
    const lines = [...section('Still light', light), ...section('Hard to read', faint)];
    return lines.length > 0 ? lines.join('\n') : null;
}
