import {IMAGE_ATTR, INLINE_OVERLAY_SELECTOR, REVEAL_ATTR, elementSelector} from '../utils/image-triage';

import {mediaFilterSelectors} from './dynamic-theme/selectors';

/**
 * MyEyes! reveal: images MyEyes darkened only to tame glare are shown as they
 * are while the pointer rests on them or keyboard focus (Tab) lands on them —
 * dimmed photos (image triage, pending ones included) and light background images
 * under the dynamic theme's overlay, from a stylesheet rule or an inline style — so photo albums and product shots can still be
 * looked at. Inverted diagrams are not revealed (a white flash).
 *
 * Focus: images are rarely focusable themselves, the link or button around
 * them is, so focusing an element reveals the dimmed images inside it (a few).
 *
 * Photophobia guards: a short intent first (a pointer passing over, or Tab
 * held down through a product grid, reveals nothing), only the innermost such
 * element under the pointer, and never anything covering most of the viewport
 * (a page background must not flip bright while the mouse moves). Leaving it,
 * moving focus away, or leaving the window hides it at once. Hover and focus
 * reveal independently: ending one doesn't hide what the other still shows.
 */

const INTENT_MS = 350;
const MAX_VIEWPORT_SHARE = 0.75;
/** Dimmed images inside one focused element that are revealed together (a card, not a whole grid). */
const MAX_FOCUS_REVEALS = 6;
// a pending image is revealed too: some never get a verdict (adr/0005)
const DIMMED_IMG = `img[${IMAGE_ATTR}="dim"], img[${IMAGE_ATTR}="glare"], img[${IMAGE_ATTR}="pending"]`;

let active = false;

// hover state
let hovered: Element | null = null; // under the pointer, maybe still waiting out the intent delay
let hoverRevealed: Element | null = null;
let hoverTimer: ReturnType<typeof setTimeout> | null = null;
// focus state
let focusTargets: Element[] = [];
let focusRevealed: Element[] = [];
let focusTimer: ReturnType<typeof setTimeout> | null = null;
// what carries REVEAL_ATTR now
let applied = new Set<Element>();

let cachedKey = '';
let cachedSelector = '';

/**
 * One selector for every overlaid element (pseudo-element parts dropped, invalid ones skipped):
 * those a stylesheet rule overlays, and those marked for an inline-style background photo.
 */
function overlaySelector(): string {
    const all: string[] = [INLINE_OVERLAY_SELECTOR];
    mediaFilterSelectors.forEach(({overlay}) => overlay.forEach((s) => all.push(elementSelector(s))));
    const key = all.join('\n');
    if (key !== cachedKey) {
        cachedKey = key;
        cachedSelector = all.filter((s) => {
            try {
                document.documentElement.matches(s);
                return true;
            } catch {
                return false;
            }
        }).join(', ');
    }
    return cachedSelector;
}

function isPageSized(el: Element): boolean {
    const r = el.getBoundingClientRect();
    return r.width * r.height > MAX_VIEWPORT_SHARE * innerWidth * innerHeight;
}

/** The dimmed image or overlaid element at or around `target`, unless it is page-sized. */
function findCandidate(target: EventTarget | null): Element | null {
    const overlaid = overlaySelector();
    for (let el = target instanceof Element ? target : null; el && el !== document.documentElement; el = el.parentElement) {
        if (el.matches(DIMMED_IMG) || (overlaid && el.matches(overlaid))) {
            return isPageSized(el) ? null : el;
        }
    }
    return null;
}

/** Make REVEAL_ATTR match what hover and focus want shown. */
function sync() {
    const wanted = new Set<Element>(focusRevealed);
    if (hoverRevealed) {
        wanted.add(hoverRevealed);
    }
    applied.forEach((el) => wanted.has(el) || el.removeAttribute(REVEAL_ATTR));
    wanted.forEach((el) => applied.has(el) || el.setAttribute(REVEAL_ATTR, ''));
    applied = wanted;
}

// --- hover ----------------------------------------------------------------

function hideHover() {
    if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
    }
    hoverRevealed = null;
    hovered = null;
    sync();
}

function onPointerOver(e: PointerEvent) {
    const next = findCandidate(e.target);
    if (next === hovered) {
        return;
    }
    hideHover();
    hovered = next;
    if (next) {
        hoverTimer = setTimeout(() => {
            hoverTimer = null;
            if (hovered === next && active) {
                hoverRevealed = next;
                sync();
            }
        }, INTENT_MS);
    }
}

function onPointerOut(e: PointerEvent) {
    if (!e.relatedTarget) {
        hideHover(); // left the window
    }
}

// --- keyboard focus -------------------------------------------------------

function hideFocus() {
    if (focusTimer) {
        clearTimeout(focusTimer);
        focusTimer = null;
    }
    focusTargets = [];
    focusRevealed = [];
    sync();
}

function isKeyboardFocus(el: Element): boolean {
    try {
        return el.matches(':focus-visible');
    } catch {
        return true; // no :focus-visible: focus on a non-text element came from the keyboard
    }
}

/** What focusing `el` shows: `el` or what it sits in, if dimmed, else the dimmed images inside it. */
function focusCandidates(el: Element): Element[] {
    const own = findCandidate(el);
    if (own) {
        return [own];
    }
    const overlaid = overlaySelector();
    const inside = el.querySelectorAll(overlaid ? `${DIMMED_IMG}, ${overlaid}` : DIMMED_IMG);
    const found: Element[] = [];
    for (let i = 0; i < inside.length && found.length < MAX_FOCUS_REVEALS; i++) {
        if (!isPageSized(inside[i])) {
            found.push(inside[i]);
        }
    }
    return found;
}

function onFocusIn(e: FocusEvent) {
    hideFocus();
    const el = e.target;
    if (!(el instanceof Element) || !isKeyboardFocus(el)) {
        return;
    }
    const targets = focusCandidates(el);
    if (!targets.length) {
        return;
    }
    focusTargets = targets;
    focusTimer = setTimeout(() => {
        focusTimer = null;
        if (active && focusTargets === targets) {
            focusRevealed = targets;
            sync();
        }
    }, INTENT_MS);
}

function onFocusOut() {
    hideFocus();
}

function hideAll() {
    hideHover();
    hideFocus();
}

export function runHoverReveal(): void {
    if (active) {
        return;
    }
    active = true;
    document.addEventListener('pointerover', onPointerOver, {passive: true, capture: true});
    document.addEventListener('pointerout', onPointerOut, {passive: true, capture: true});
    document.addEventListener('focusin', onFocusIn, {passive: true, capture: true});
    document.addEventListener('focusout', onFocusOut, {passive: true, capture: true});
    window.addEventListener('blur', hideAll);
}

export function stopHoverReveal(): void {
    active = false;
    hideAll();
    document.removeEventListener('pointerover', onPointerOver, {capture: true});
    document.removeEventListener('pointerout', onPointerOut, {capture: true});
    document.removeEventListener('focusin', onFocusIn, {capture: true});
    document.removeEventListener('focusout', onFocusOut, {capture: true});
    window.removeEventListener('blur', hideAll);
}
