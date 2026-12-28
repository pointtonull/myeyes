import {IMAGE_ATTR, INLINE_OVERLAY_SELECTOR, REVEAL_ATTR, elementSelector} from '../utils/image-triage';

import {mediaFilterSelectors} from './dynamic-theme/selectors';

/**
 * MyEyes! reveal: images MyEyes darkened only to tame glare are shown as they
 * are while the pointer rests on them or keyboard focus (Tab) lands on them —
 * dimmed photos (image triage, pending ones included) and light background images
 * under the dynamic theme's overlay, from a stylesheet rule or an inline style —
 * so photo albums and product shots can still be looked at. Inverted diagrams are not revealed (a white flash).
 *
 * Hover: a tile with `pointer-events: none` (a lazy loader's, inside a link) is never what the
 * pointer hits, so those inside the hit element are found by where the pointer is.
 *
 * Focus: images are rarely focusable themselves, the link or button around
 * them is, so focusing an element reveals the dimmed images inside it (a few).
 *
 * Photophobia guards: a short intent first (a pointer passing over, or Tab
 * held down through a product grid, reveals nothing), only the innermost such
 * element under the pointer, and never anything covering most of the viewport
 * (a page background must not flip bright while the mouse moves). Leaving it,
 * moving focus away, or leaving the window hides it at once. Hover, focus and
 * look-at-a-photo reveal independently: ending one doesn't hide what another
 * still shows.
 *
 * Look at a photo (adr/0019): a phone has no pointer to rest, so the user arms a one-shot mode (a
 * message from the background) and the next tap on a dimmed photo reveals that one photo. That tap
 * is swallowed, so a link around the photo does not open; a tap on anything else disarms and goes
 * on as normal. The next tap, any scroll, or the page being hidden shows it dimmed again. Nothing
 * reveals on a timer or on a hold (adr/0005's photophobia guards).
 */

const INTENT_MS = 350;
const MAX_VIEWPORT_SHARE = 0.75;
/** Dimmed images inside one focused element that are revealed together (a card, not a whole grid). */
const MAX_FOCUS_REVEALS = 6;
/** Elements the pointer cannot hit that are looked at inside the one it hit (a card, not a whole grid). */
const MAX_UNHITTABLE = 20;
/**
 * How long an armed look-at-a-photo mode waits for its tap. The hint that arms it is on screen for a
 * moment only, so an armed mode must not outlive it for long: a link that silently stops opening
 * is worse than redoing the arming. A choice, not a measured value.
 */
export const ARMED_MS = 30000;
// a pending image is revealed too: some never get a verdict (adr/0005)
const DIMMED_IMG = `img[${IMAGE_ATTR}="dim"], img[${IMAGE_ATTR}="glare"], img[${IMAGE_ATTR}="pending"]`;

let active = false;

// hover state
let hovered: Element | null = null; // under the pointer, maybe still waiting out the intent delay
let hoverRevealed: Element | null = null;
let hoverTimer: ReturnType<typeof setTimeout> | null = null;
let unhittable: Element[] = []; // `pointer-events: none` candidates inside the element the pointer last hit
// focus state
let focusTargets: Element[] = [];
let focusRevealed: Element[] = [];
let focusTimer: ReturnType<typeof setTimeout> | null = null;
// look-at-a-photo state (adr/0019)
let lookArmed = false;
let lookRevealed: Element | null = null; // never more than one
let lookTimer: ReturnType<typeof setTimeout> | null = null;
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

function isRevealable(el: Element): boolean {
    const overlaid = overlaySelector();
    return el.matches(DIMMED_IMG) || (Boolean(overlaid) && el.matches(overlaid));
}

/** The dimmed image or overlaid element at or around `target`, unless it is page-sized. */
function findCandidate(target: EventTarget | null): Element | null {
    for (let el = target instanceof Element ? target : null; el && el !== document.documentElement; el = el.parentElement) {
        if (isRevealable(el)) {
            return isPageSized(el) ? null : el;
        }
    }
    return null;
}

/**
 * The dimmed images and overlaid elements inside `host` that the pointer cannot hit (`pointer-events: none`,
 * as a lazy loader's tile inside a link has): the pointer lands on `host`, never on them, so they are
 * found by where they are. Nothing inside a page-sized host, which would be most of the page to search.
 */
function findUnhittable(host: Element): Element[] {
    const found: Element[] = [];
    if (host === document.body || isPageSized(host)) {
        return found;
    }
    const overlaid = overlaySelector();
    const inside = host.querySelectorAll(overlaid ? `${DIMMED_IMG}, ${overlaid}` : DIMMED_IMG);
    for (let i = 0; i < inside.length && found.length < MAX_UNHITTABLE; i++) {
        if (getComputedStyle(inside[i]).pointerEvents === 'none') {
            found.push(inside[i]);
        }
    }
    return found;
}

/** The smallest of `list` (not page-sized) with the point inside it: the innermost one under the pointer. */
function unhittableAt(list: Element[], x: number, y: number): Element | null {
    let best: Element | null = null;
    let bestArea = Infinity;
    for (const el of list) {
        if (!el.isConnected || !isRevealable(el)) {
            continue;
        }
        const r = el.getBoundingClientRect();
        const area = r.width * r.height;
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom && area < bestArea && !isPageSized(el)) {
            best = el;
            bestArea = area;
        }
    }
    return best;
}

/** Make REVEAL_ATTR match what hover, focus and look-at-a-photo want shown. */
function sync() {
    const wanted = new Set<Element>(focusRevealed);
    if (hoverRevealed) {
        wanted.add(hoverRevealed);
    }
    if (lookRevealed) {
        wanted.add(lookRevealed);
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

function setHovered(next: Element | null) {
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

/** What is under the pointer: an element it cannot hit (inside the one it hit), else what the hit element sits in. */
function underPointer(target: EventTarget | null, x: number, y: number): Element | null {
    return unhittableAt(unhittable, x, y) || findCandidate(target);
}

function onPointerOver(e: PointerEvent) {
    unhittable = e.target instanceof Element ? findUnhittable(e.target) : [];
    setHovered(underPointer(e.target, e.clientX, e.clientY));
}

/** Only while the element under the pointer holds some it cannot hit: the pointer may cross into one of them with no new pointerover. */
function onPointerMove(e: PointerEvent) {
    if (unhittable.length) {
        setHovered(underPointer(e.target, e.clientX, e.clientY));
    }
}

function onPointerOut(e: PointerEvent) {
    if (!e.relatedTarget) {
        unhittable = [];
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

// --- look at a photo (touch, adr/0019) --------------------------------------

function clearLookTimer() {
    if (lookTimer) {
        clearTimeout(lookTimer);
        lookTimer = null;
    }
}

function hideLook() {
    if (lookRevealed) {
        lookRevealed = null;
        sync();
    }
}

function disarmLook() {
    clearLookTimer();
    lookArmed = false;
}

/**
 * Arm the one-shot mode: the next tap on a dimmed photo reveals it (and goes no further), any other
 * tap disarms. False when MyEyes! is not running on this page, so there is nothing to look at.
 */
export function armLookAtPhoto(): boolean {
    if (!active) {
        return false;
    }
    hideLook();
    clearLookTimer();
    lookArmed = true;
    lookTimer = setTimeout(disarmLook, ARMED_MS);
    return true;
}

/** What a tap is for when it lands on one of these: it keeps it, whatever photo lies under it. */
const CONTROLS = 'button, input, select, textarea, label, summary, [role="button"]';

/** The photo under `layer` at (x, y) that belongs to the same card: they share a parent that is not the page. */
function photoUnder(layer: Element, x: number, y: number): Element | null {
    for (const el of document.elementsFromPoint(x, y)) {
        if (!isRevealable(el)) {
            continue;
        }
        let card: Element | null = el.parentElement;
        while (card && !card.contains(layer)) {
            card = card.parentElement;
        }
        // a dialog or a fixed bar over the page shares only the body with a photo far below it
        const ofTheCard = card && card !== document.body && card !== document.documentElement && !isPageSized(card);
        return ofTheCard && !isPageSized(el) ? el : null;
    }
    return null;
}

/**
 * The dimmed image or overlaid element a tap at (x, y) landed on: one the tap cannot hit, one it hit or sits
 * in, else one under a layer of its own card (a stretched link, a caption box, a layer against saving the
 * photo), unless the tap is for a control.
 */
function tappedPhoto(target: EventTarget | null, x: number, y: number): Element | null {
    const cannotHit = target instanceof Element ? findUnhittable(target) : [];
    const photo = unhittableAt(cannotHit, x, y) || findCandidate(target);
    if (photo || !(target instanceof Element) || target.closest(CONTROLS)) {
        return photo;
    }
    return photoUnder(target, x, y);
}

/**
 * A tap is a `click` (a pan, a pinch and a long press make none). The one that lands on a dimmed photo
 * while armed is stopped here, before the page or a link around the photo sees it; every other tap
 * shows the photo dimmed again, disarms, and goes on.
 */
function onLookClick(e: MouseEvent) {
    if (!lookArmed && !lookRevealed) {
        return;
    }
    const wasArmed = lookArmed;
    disarmLook();
    hideLook();
    const photo = wasArmed ? tappedPhoto(e.target, e.clientX, e.clientY) : null;
    if (!photo) {
        return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    lookRevealed = photo;
    sync();
}

/** A scroll of the page or of anything in it hides the photo again (an armed mode stays armed). */
function onLookScroll() {
    hideLook();
}

/** The page went to the background: nothing stays shown or armed. */
function onLookHidden() {
    if (document.visibilityState === 'hidden') {
        disarmLook();
        hideLook();
    }
}

function hideAll() {
    unhittable = [];
    hideHover();
    hideFocus();
    disarmLook();
    hideLook();
}

export function runHoverReveal(): void {
    if (active) {
        return;
    }
    active = true;
    document.addEventListener('pointerover', onPointerOver, {passive: true, capture: true});
    document.addEventListener('pointermove', onPointerMove, {passive: true, capture: true});
    document.addEventListener('pointerout', onPointerOut, {passive: true, capture: true});
    document.addEventListener('focusin', onFocusIn, {passive: true, capture: true});
    document.addEventListener('focusout', onFocusOut, {passive: true, capture: true});
    window.addEventListener('blur', hideAll);
    // not passive: the tap that reveals a photo is stopped before a link around it opens
    window.addEventListener('click', onLookClick, {capture: true});
    document.addEventListener('scroll', onLookScroll, {passive: true, capture: true});
    document.addEventListener('visibilitychange', onLookHidden);
}

export function stopHoverReveal(): void {
    active = false;
    hideAll();
    document.removeEventListener('pointerover', onPointerOver, {capture: true});
    document.removeEventListener('pointermove', onPointerMove, {capture: true});
    document.removeEventListener('pointerout', onPointerOut, {capture: true});
    document.removeEventListener('focusin', onFocusIn, {capture: true});
    document.removeEventListener('focusout', onFocusOut, {capture: true});
    window.removeEventListener('blur', hideAll);
    window.removeEventListener('click', onLookClick, {capture: true});
    document.removeEventListener('scroll', onLookScroll, {capture: true});
    document.removeEventListener('visibilitychange', onLookHidden);
}
