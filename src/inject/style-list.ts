/**
 * MyEyes!: reads the elements in view for the report's style list
 * (utils/style-list, adr/0013): their colors as themed, then as the page wrote
 * them. For the second reading the theme is switched off and on again inside one
 * script task, so no frame is ever painted without it: nothing flashes.
 * No page text leaves this script.
 */
import {intersect} from '../utils/redaction';
import {parseColorWithCache} from '../utils/color';
import {selectorPart, styleList} from '../utils/style-list';
import type {Colors, Sample} from '../utils/style-list';

import {parentOf, shadowRootOf} from './redaction-map';

const MAX_ELEMENTS = 3000;
/** The canvas behind a page that paints no background of its own. */
const PAGE_CANVAS = 'rgb(255, 255, 255)';
const NO_TRANSITIONS = '*, *::before, *::after { transition: none !important; }';

type Root = Document | ShadowRoot;

function isShown(el: Element): boolean {
    const visible = (el as any).checkVisibility({checkOpacity: true, checkVisibilityCSS: true});
    return visible && Boolean(intersect(el.getBoundingClientRect(), {x: 0, y: 0, width: innerWidth, height: innerHeight}));
}

/** The elements in view, and every tree the theme has styles in. */
function survey(): {elements: Element[]; roots: Root[]} {
    const elements: Element[] = [];
    const roots: Root[] = [document];
    function walk(root: Node) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
        for (let node = walker.currentNode; node; node = walker.nextNode()!) {
            if (!(node instanceof Element)) {
                continue;
            }
            if (elements.length < MAX_ELEMENTS && isShown(node)) {
                elements.push(node);
            }
            const shadow = shadowRootOf(node);
            if (shadow) {
                roots.push(shadow);
                walk(shadow);
            }
        }
    }
    walk(document.documentElement);
    return {elements, roots};
}

function hasText(el: Element): boolean {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return Boolean(el.value || el.placeholder);
    }
    return Array.from(el.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '');
}

function read(elements: Element[], canvas: string | null): Colors[] {
    const backdrops = new Map<Element, string | null>();

    function backdropOf(el: Element | null): string | null {
        if (!el) {
            return canvas;
        }
        let known = backdrops.get(el);
        if (known === undefined) {
            const style = getComputedStyle(el);
            if (style.backgroundImage !== 'none') {
                known = null;
            } else {
                const color = parseColorWithCache(style.backgroundColor);
                known = color && (color.a ?? 1) >= 0.5 ? style.backgroundColor : backdropOf(parentOf(el));
            }
            backdrops.set(el, known);
        }
        return known;
    }

    return elements.map((el) => {
        const style = getComputedStyle(el);
        return {background: style.backgroundColor, image: style.backgroundImage, text: style.color, backdrop: backdropOf(el)};
    });
}

/** The theme's style elements, and the sheets it adopts (their first rule names it). */
function themeSheets(root: Root): CSSStyleSheet[] {
    const elements = Array.from(root.querySelectorAll<HTMLStyleElement>('style.darkreader')).map((style) => style.sheet!);
    const adopted: CSSStyleSheet[] = Array.from((root.adoptedStyleSheets as any)?.wrappedJSObject ?? root.adoptedStyleSheets ?? []);
    const ours = adopted.filter((sheet) => (sheet.cssRules[0] as CSSStyleRule)?.selectorText?.startsWith('#__darkreader'));
    return [...elements, ...ours].filter(Boolean);
}

function flushStyles(): number {
    return document.documentElement.offsetHeight;
}

/** Synchronous from start to end: that is what keeps it off the screen. */
function withoutTheme<T>(roots: Root[], task: () => T): T {
    const sheets = roots.flatMap(themeSheets);
    const wasDisabled = sheets.map((sheet) => sheet.disabled);
    // a color in transition reads as the one it starts from
    const calms = roots.map((root) => {
        const style = document.createElement('style');
        style.className = 'darkreader';
        style.textContent = NO_TRANSITIONS;
        (root instanceof Document ? root.documentElement : root).appendChild(style);
        return style;
    });
    try {
        sheets.forEach((sheet) => sheet.disabled = true);
        return task();
    } finally {
        sheets.forEach((sheet, i) => sheet.disabled = wasDisabled[i]);
        // the theme's colors must be back before transitions are, or they would animate from light
        flushStyles();
        calms.forEach((style) => style.remove());
    }
}

function selectorOf(el: Element): string {
    const chain = [el];
    for (let parent = parentOf(el); parent && chain.length < 3; parent = parentOf(parent)) {
        if (parent !== document.body && parent !== document.documentElement) {
            chain.unshift(parent);
        }
    }
    return chain.map((node) => selectorPart(node.localName, Array.from(node.classList))).join(' > ');
}

/** null when there is nothing to list, or when it cannot be read. */
export function collectStyleList(): string | null {
    // the filter modes repaint the whole page: its colors as computed are not the ones seen
    if (document.documentElement.getAttribute('data-darkreader-mode')?.startsWith('filter')) {
        return null;
    }
    try {
        const {elements, roots} = survey();
        const themed = read(elements, null);
        const page = withoutTheme(roots, () => read(elements, PAGE_CANVAS));
        return styleList(elements.map((el, i): Sample => {
            const {width, height} = el.getBoundingClientRect();
            return {selector: selectorOf(el), hasText: hasText(el), width, height, themed: themed[i], page: page[i]};
        }));
    } catch (err) {
        return null;
    }
}
