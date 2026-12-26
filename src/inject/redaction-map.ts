/**
 * MyEyes!: where the visible text and pictures of the page are, for the report
 * screenshot to paint over (utils/redaction, adr/0012). Reads the page only, and
 * answers with boxes: no text leaves this script. When in doubt a box is kept.
 */
import {intersect} from '../utils/redaction';
import type {Box, RedactionMap, TextBox} from '../utils/redaction';

/** Shown as they are up to this size: toolbar icons are what a report is often about. */
const ICON_SIDE = 24;
const PICTURE_TAGS = new Set(['img', 'video', 'canvas', 'iframe', 'frame', 'object', 'embed', 'image']);
const WORDLESS_INPUTS = new Set(['checkbox', 'radio', 'range', 'color', 'hidden', 'image']);

export function shadowRootOf(el: Element): ShadowRoot | null {
    // Firefox hands content scripts closed roots as a property, Chrome as a call
    const closed = (el as Element & {openOrClosedShadowRoot?: ShadowRoot | null}).openOrClosedShadowRoot;
    if (closed !== undefined) {
        return closed;
    }
    const dom = (globalThis as {chrome?: {dom?: {openOrClosedShadowRoot?: (el: HTMLElement) => ShadowRoot | null}}}).chrome?.dom;
    if (dom?.openOrClosedShadowRoot && el instanceof HTMLElement) {
        return dom.openOrClosedShadowRoot(el);
    }
    return el.shadowRoot;
}

export function parentOf(node: Node): Element | null {
    return node.parentElement || (node.parentNode as ShadowRoot | null)?.host || null;
}

/** A photo behind text; repeating textures and vector art carry nothing personal. */
function hasPhotoBackground(style: CSSStyleDeclaration): boolean {
    const image = style.backgroundImage;
    return image.includes('url(') && !image.includes('data:image/svg')
        && (style.backgroundRepeat.includes('no-repeat') || /cover|contain/.test(style.backgroundSize));
}

/**
 * Words a stylesheet writes (::before, ::after) have no box of their own, so their
 * element is blurred. A lone character is an icon.
 */
function hasGeneratedWords(el: Element): boolean {
    return ['::before', '::after'].some((pseudo) => /attr\(|"[^"]*[\p{L}\p{N}]{2}/u.test(getComputedStyle(el, pseudo).content));
}

function fieldText(el: Element): boolean {
    if (el instanceof HTMLInputElement) {
        return !WORDLESS_INPUTS.has(el.type) && (el.type === 'file' || Boolean(el.value || el.placeholder));
    }
    if (el instanceof HTMLTextAreaElement) {
        return Boolean(el.value || el.placeholder);
    }
    return el instanceof HTMLSelectElement;
}

interface Crop {
    /** What the element leaves visible of its content, null when it crops nothing. */
    box: Box | null;
    /** Further up, containers may not crop an out-of-flow box. */
    outOfFlow: boolean;
}

function collect(): RedactionMap {
    const viewport = {x: 0, y: 0, width: innerWidth, height: innerHeight};
    const texts: TextBox[] = [];
    const pictures: Box[] = [];
    const range = document.createRange();
    // a page has many texts under the same few ancestors
    const transparency = new Map<Element, boolean>();
    const crops = new Map<Element, Crop>();

    function isTransparent(el: Element | null): boolean {
        if (!el) {
            return false;
        }
        let known = transparency.get(el);
        if (known === undefined) {
            transparency.set(el, known = getComputedStyle(el).opacity === '0' || isTransparent(parentOf(el)));
        }
        return known;
    }

    function isVisible(el: Element) {
        return getComputedStyle(el).visibility === 'visible' && !isTransparent(el);
    }

    function cropOf(el: Element): Crop {
        let known = crops.get(el);
        if (!known) {
            const style = getComputedStyle(el);
            const cropping = (style.overflowX !== 'visible' || style.overflowY !== 'visible')
                && style.display !== 'inline' && style.display !== 'contents';
            crops.set(el, known = {
                box: cropping ? el.getBoundingClientRect() : null,
                outOfFlow: style.position === 'absolute' || style.position === 'fixed',
            });
        }
        return known;
    }

    /** What scrolled or cropped containers leave of a box, so hidden rows do not wipe the header above. */
    function clipped(box: Box, el: Element): Box | null {
        let result: Box | null = intersect(box, viewport);
        for (let current: Element | null = el; result && current && current !== document.body && current !== document.documentElement; current = current.parentElement) {
            const crop = cropOf(current);
            if (crop.box) {
                result = intersect(result, crop.box);
            }
            if (crop.outOfFlow) {
                break;
            }
        }
        return result;
    }

    function addElement(el: Element) {
        // most of a long page is off screen: ask nothing more about that
        const rect = el.getBoundingClientRect();
        if (!intersect(rect, viewport)) {
            return;
        }
        const style = getComputedStyle(el);
        const isPicture = PICTURE_TAGS.has(el.localName) || (el instanceof HTMLInputElement && el.type === 'image');
        const photo = hasPhotoBackground(style);
        const field = fieldText(el);
        const generated = hasGeneratedWords(el);
        if (!(isPicture || photo || field || generated) || !isVisible(el)) {
            return;
        }
        const box = clipped(rect, el);
        if (!box) {
            return;
        }
        if (generated || ((isPicture || photo) && (box.width > ICON_SIDE || box.height > ICON_SIDE))) {
            pictures.push(box);
        }
        if (field) {
            const left = parseFloat(style.borderLeftWidth) || 0;
            const top = parseFloat(style.borderTopWidth) || 0;
            const inner = intersect(box, {
                x: rect.x + left,
                y: rect.y + top,
                width: rect.width - left - (parseFloat(style.borderRightWidth) || 0),
                height: rect.height - top - (parseFloat(style.borderBottomWidth) || 0),
            });
            if (inner) {
                texts.push({...inner, fontSize: parseFloat(style.fontSize) || inner.height, field: true});
            }
        }
    }

    function addText(node: Node) {
        const parent = parentOf(node);
        if (!parent || !node.textContent!.trim()) {
            return;
        }
        range.selectNodeContents(node);
        const rects = Array.from(range.getClientRects()).filter((rect) => intersect(rect, viewport));
        if (rects.length === 0 || !isVisible(parent)) {
            return;
        }
        const fontSize = parseFloat(getComputedStyle(parent).fontSize);
        for (const rect of rects) {
            const box = clipped(rect, parent);
            if (box) {
                texts.push({...box, fontSize: fontSize || box.height});
            }
        }
    }

    function walk(root: Node) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.nodeType === Node.TEXT_NODE) {
                addText(node);
                continue;
            }
            const el = node as Element;
            addElement(el);
            const shadow = shadowRootOf(el);
            if (shadow) {
                walk(shadow);
            }
        }
    }

    // a photo behind the whole page fills the window, whatever size html or body are
    const roots = [document.documentElement, document.body].filter(Boolean);
    if (roots.some((el) => hasPhotoBackground(getComputedStyle(el)))) {
        pictures.push(viewport);
    }
    walk(document.documentElement);
    const scroller = document.scrollingElement || document.documentElement;
    return {
        width: innerWidth,
        height: innerHeight,
        clientWidth: scroller.clientWidth,
        clientHeight: scroller.clientHeight,
        scale: devicePixelRatio,
        texts,
        pictures,
    };
}

/** null when the page cannot be mapped: the boxes would not line up (pinch zoom), or something failed. */
export function collectRedactionMap(): RedactionMap | null {
    if (window.visualViewport && Math.abs(window.visualViewport.scale - 1) > 0.01) {
        return null;
    }
    try {
        return collect();
    } catch (err) {
        return null;
    }
}
