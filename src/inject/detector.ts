import type {DetectorHint} from '../definitions';
import {BLACK, WHITE, isThemeRedundant} from '../utils/brightness-effect';
import type {RGB} from '../utils/brightness-effect';
import {getSRGBLightness, parseColorWithCache} from '../utils/color';
import {isSystemDarkModeEnabled} from '../utils/media-query';

import {pageIsInverted, sampleViewportBrightness} from './brightness-probe';
import {logInfo} from './utils/log';

const COLOR_SCHEME_META_SELECTOR = 'meta[name="color-scheme"]';

// MyEyes!: upstream also said "dark" for a root filter containing `invert(1)`. That guessed the page
// was light and inverted, and missed `invert(90%)` (Stylus), which Firefox writes `invert(0.9)`. A page
// inverted by another extension is now left to the probe, which reads what the screen shows
// (see runCheck, isAlreadyDark and brightness-probe).
// MyEyes!: upstream took `color-scheme: dark` on the root as "dark" without a look. A page can declare
// that and paint white (a next-themes site whose "dark" variables are white), so only the paint decides.
function hasBuiltInDarkTheme() {
    const rootStyle = getComputedStyle(document.documentElement);

    const CELL_SIZE = 256;
    const MAX_ROW_COUNT = 4;
    const winWidth = innerWidth;
    const winHeight = innerHeight;
    const stepX = Math.floor(winWidth / Math.min(MAX_ROW_COUNT, Math.ceil(winWidth / CELL_SIZE)));
    const stepY = Math.floor(winHeight / Math.min(MAX_ROW_COUNT, Math.ceil(winHeight / CELL_SIZE)));

    const processedElements = new Set<Element>();

    for (let y = Math.floor(stepY / 2); y < winHeight; y += stepY) {
        for (let x = Math.floor(stepX / 2); x < winWidth; x += stepX) {
            const element = document.elementFromPoint(x, y);
            if (!element || processedElements.has(element) || element.tagName.toLocaleLowerCase() === 'img') {
                continue;
            }
            processedElements.add(element);
            const style = element === document.documentElement ? rootStyle : getComputedStyle(element);
            const bgColor = parseColorWithCache(style.backgroundColor);
            if (!bgColor) {
                return false;
            }
            if (bgColor.r === 24 && bgColor.g === 26 && bgColor.b === 27) {
                // For some websites changes to CSSStyleSheet.disabled and HTMLStyleElement.textContent
                // are not being applied synchronously. For example https://zorin.com/
                // Probably a browser bug. Treat as not having a dark theme.
                return false;
            }
            if (bgColor.a === 1) {
                const bgLightness = getSRGBLightness(bgColor.r, bgColor.g, bgColor.b);
                if (bgLightness > 0.6) {
                    return false;
                }
            } else {
                const textColor = parseColorWithCache(style.color);
                if (!textColor) {
                    return false;
                }
                const textLightness = getSRGBLightness(textColor.r, textColor.g, textColor.b);
                if (textLightness < 0.4) {
                    return false;
                }
            }
        }
    }

    return canvasIsDark(rootStyle);
}

// MyEyes!: the last part of the strict test, moved out unchanged so that looksDarkForNow can use it alone
// what the page paints on its canvas (the root's background, then the body's, over the default white)
function canvasIsDark(rootStyle: CSSStyleDeclaration): boolean {
    const rootColor = parseColorWithCache(rootStyle.backgroundColor);
    if (!rootColor) {
        return false;
    }

    const bodyColor = document.body ? parseColorWithCache(getComputedStyle(document.body).backgroundColor) : {r: 0, g: 0, b: 0, a: 0};
    if (!bodyColor) {
        return false;
    }

    if (rootColor.a === 0 && bodyColor.a === 0) {
        const rootTextColor = parseColorWithCache(rootStyle.color);
        if (rootTextColor) {
            const textLightness = getSRGBLightness(rootTextColor.r, rootTextColor.g, rootTextColor.b);
            return textLightness > 0.5;
        }
    }

    const rootLightness = (1 - rootColor.a!) + rootColor.a! * getSRGBLightness(rootColor.r, rootColor.g, rootColor.b);
    const finalLightness = (1 - bodyColor.a!) * rootLightness + bodyColor.a! * getSRGBLightness(bodyColor.r, bodyColor.g, bodyColor.b);

    return finalLightness < 0.5;
}

/**
 * MyEyes!: a cheap look at what the page paints on its canvas, for a page the detector cannot judge yet
 * (an empty single-page-app shell, see canCheckForStyle). The strict test is no use there: its sample
 * points land on the root, whose transparent background and default dark text it reads as "light" even
 * when the body paints the whole canvas dark. Only for a page with no theme on it (adr/0007's hold);
 * under another extension's inverting filter it says "no".
 */
export function looksDarkForNow(): boolean {
    return !pageIsInverted() && canvasIsDark(getComputedStyle(document.documentElement));
}

/** The sheets of the theme (any engine), the ones the verdict switches off to look at the page without it. */
function themeSheets(): CSSStyleSheet[] {
    return Array.from(document.styleSheets).filter((s) => (s.ownerNode as HTMLElement)?.classList.contains('darkreader'))
        .concat(
            Array.isArray(document.adoptedStyleSheets) ? Array.from(document.adoptedStyleSheets).filter(
                (s) => (s.cssRules?.[0] as CSSStyleRule)?.selectorText?.startsWith('#__darkreader')
            ) : [],
        );
}

/**
 * MyEyes!: runs `read` with the theme's sheets off, in the same task, so no un-themed frame is ever painted.
 * A page can transition the very properties the theme changes (a reduced-motion reset gives every property a
 * .01 ms transition), and a computed value read right after the change is then still the themed one: the
 * detector would judge its own theme and call any such page dark. So transitions are off while the sheets
 * are switched (`none`, not a zero duration: that leaves those already running in place), and the themed
 * styles are computed again *before* they are allowed back, or the page would fade in from its un-themed
 * colours. The selectors carry an id's specificity, to outrank a page's own `!important` transition rules.
 */
function withoutTheme<T>(sheets: CSSStyleSheet[], read: () => T): T {
    const still = document.createElement('style');
    still.className = 'darkreader darkreader--still';
    still.textContent = ':not(#_), :not(#_)::before, :not(#_)::after { transition: none !important; }';
    document.documentElement.append(still);
    sheets.forEach((sheet) => sheet.disabled = true);
    try {
        return read();
    } finally {
        sheets.forEach((sheet) => sheet.disabled = false);
        document.documentElement.getBoundingClientRect(); // computes the themed styles now
        still.remove();
    }
}

/** Does something other than the theme invert the page (see pageIsInverted)? Looks with the theme's sheets off. */
function invertedWithoutTheme(): boolean {
    return withoutTheme(themeSheets(), pageIsInverted);
}

function runCheck(callback: (hasDarkTheme: boolean) => void, onTurnedLight?: () => void) {
    // A page's declaration that it is light is final (under another extension's inverting filter the screen
    // shows the opposite, so not there). MyEyes!: a declaration that it is dark (color-scheme meta or
    // property, a `dark` class, data-theme) is not, as upstream had it: the page can paint white all the same
    const colorSchemeMeta = document.querySelector(COLOR_SCHEME_META_SELECTOR) as HTMLMetaElement | null;
    const scheme = colorSchemeMeta?.content.toLocaleLowerCase();
    if ((scheme === 'light' || scheme === 'only light') && !invertedWithoutTheme()) {
        callback(false);
        return;
    }

    const darkThemeDetected = isAlreadyDark();
    // decided before the page has finished loading: its look may still change, look once more
    // after `load` (a light declaration above is final). A dark page is watched all its life either way
    const early = document.readyState !== 'complete';
    callback(darkThemeDetected);
    if (!darkThemeDetected) {
        scheduleRecheck(callback, onTurnedLight);
    } else if (onTurnedLight) {
        scheduleDarkRecheck(onTurnedLight, early);
    }
}

/**
 * MyEyes!: is the page dark without our theme? The strict test (hasBuiltInDarkTheme: any light
 * point says "light") first; when it says light, the brightness of the whole viewport decides
 * (utils/brightness-effect): measured without the theme and with it, a theme that does not
 * change the total brightness considerably is not worth applying. The theme's sheets are only
 * switched off and on inside this call, so no un-themed frame is ever painted.
 * `mediaColor`: what a cell under a picture, video, canvas or frame counts as (brightness-probe).
 */
function isAlreadyDark(mediaColor: RGB = WHITE): boolean {
    const drSheets = themeSheets();
    let strictlyDark = false;
    let before = 1;
    withoutTheme(drSheets, () => {
        // the strict test reads computed colours: under an inverting filter it says the opposite of the screen
        strictlyDark = !pageIsInverted() && hasBuiltInDarkTheme();
        if (!strictlyDark) {
            before = sampleViewportBrightness(mediaColor);
        }
    });
    if (strictlyDark) {
        return true;
    }
    // only a page that is dark by itself needs its "after" measured (filter engines invert in the
    // compositor, so their themed page reads the same: the dark "before" decides alone)
    const after = isThemeRedundant(before, null) && drSheets.length > 0 ? sampleViewportBrightness(mediaColor) : null;
    const redundant = isThemeRedundant(before, after);
    logInfo(`brightness without theme ${before.toFixed(3)}, with ${after === null ? 'n/a' : after.toFixed(3)}: theme ${redundant ? 'not needed' : 'kept'}`);
    return redundant;
}

const RECHECK_DELAY_MS = 1000;
let recheckTimer = 0;
let recheckLoadListener: (() => void) | null = null;

/**
 * The first check runs as soon as the page has some style, which can be a loading shell that is
 * not what the page ends up as (Calendar's dark theme lands after its scripts run). One more look
 * a moment after the page has loaded; once is enough, a page judged light is not watched for later
 * changes. One that turns out dark then is watched like any dark page (watchDarkPage).
 */
function scheduleRecheck(callback: (hasDarkTheme: boolean) => void, onTurnedLight?: () => void) {
    stopRecheck();
    const later = () => {
        recheckTimer = window.setTimeout(() => {
            recheckTimer = 0;
            if (isAlreadyDark()) {
                callback(true);
                if (onTurnedLight) {
                    watchDarkPage(onTurnedLight);
                }
            }
        }, RECHECK_DELAY_MS);
    };
    if (document.readyState === 'complete') {
        later();
    } else {
        recheckLoadListener = () => {
            recheckLoadListener = null;
            later();
        };
        addEventListener('load', recheckLoadListener, {once: true, passive: true});
    }
}

function stopRecheck() {
    if (recheckTimer) {
        clearTimeout(recheckTimer);
        recheckTimer = 0;
    }
    if (recheckLoadListener) {
        removeEventListener('load', recheckLoadListener);
        recheckLoadListener = null;
    }
}

let darkRecheckTimer = 0;
let darkRecheckLoadListener: (() => void) | null = null;
let darkWatchObservers: MutationObserver[] = [];
let darkWatchTimer = 0;
let darkWatchEvents: (() => void) | null = null;

/**
 * The same look the other way round: a page judged dark before it finished loading (a dark splash
 * or shell in front of a light app) gets one more look a moment after `load`, and when it turned
 * out light `onTurnedLight` asks for the theme back. A page that is light for the seconds between
 * the flip and this look is the price of not holding the verdict back until `load`.
 *
 * A page judged dark is then watched for the rest of its life (watchDarkPage), `early` or not: a
 * single-page app can show a dark view and navigate, in the same document, to a light one, and
 * that is no new document, so no new verdict (ankiweb.net with anki-tab's dark Settings view).
 *
 * It has its own timer, listeners and observer, apart from stopDarkThemeDetector: the verdict
 * itself makes the background answer with a CLEAN_UP, which stops the detector. What the page
 * should look like then is the background's call, which knows the current settings (Disabled,
 * Enabled, switched off), so a stale look is harmless.
 */
function scheduleDarkRecheck(onTurnedLight: () => void, early: boolean) {
    stopDarkRecheck();
    if (!early) {
        // the verdict came after `load`: no loading shell to look at again, only the later life
        watchDarkPage(onTurnedLight);
        return;
    }
    const later = () => {
        darkRecheckTimer = window.setTimeout(() => {
            darkRecheckTimer = 0;
            // pictures that arrived since (avatars, thumbnails) are not a page that turned light
            if (!isAlreadyDark(BLACK)) {
                onTurnedLight();
            } else {
                watchDarkPage(onTurnedLight);
            }
        }, RECHECK_DELAY_MS);
    };
    darkRecheckLoadListener = () => {
        darkRecheckLoadListener = null;
        later();
    };
    addEventListener('load', darkRecheckLoadListener, {once: true, passive: true});
}

/**
 * Looks again at a page judged dark when its look can have changed: an attribute of the root or the
 * body changed (a class or `data-theme` that switches the page's colours), or the address did (back,
 * forward, a #hash, or a single-page app's history.pushState, which fires no event but is seen as soon
 * as the new view changes the document). Either sets one look going RECHECK_DELAY_MS later, so the new
 * view has been built, and no more than one look per RECHECK_DELAY_MS. A page that only changes its
 * content (a feed, a clock, a chat) never makes it look, and a quiet page costs no timer. The look
 * does not trigger itself: it appends and removes a style element on the root (withoutTheme), which
 * is neither an attribute nor an address change. The first light look calls `onTurnedLight` and ends
 * the watch (the background sends the theme back with the detector switched off, so a page is judged
 * light at most once more). Same look as the one after `load`: pictures count as black.
 */
function watchDarkPage(onTurnedLight: () => void) {
    stopDarkWatch();
    let lastHref = location.href;
    const lookSoon = () => {
        if (darkWatchTimer) {
            return;
        }
        darkWatchTimer = window.setTimeout(() => {
            darkWatchTimer = 0;
            lastHref = location.href;
            if (!isAlreadyDark(BLACK)) {
                stopDarkWatch();
                onTurnedLight();
            }
        }, RECHECK_DELAY_MS);
    };
    // not the extension's own marks on the root (the verdict's clean-up removes them)
    const ours = (name: string | null) => name !== null && /^data-(darkreader|myeyes)/.test(name);
    const attributes = new MutationObserver((records) => {
        if (records.some((r) => !ours(r.attributeName))) {
            lookSoon();
        }
    });
    attributes.observe(document.documentElement, {attributes: true});
    if (document.body) {
        attributes.observe(document.body, {attributes: true});
    }
    const content = new MutationObserver(() => {
        if (location.href !== lastHref) {
            lookSoon();
        }
    });
    content.observe(document.documentElement, {childList: true, subtree: true});
    darkWatchObservers = [attributes, content];
    darkWatchEvents = lookSoon;
    addEventListener('popstate', lookSoon, {passive: true});
    addEventListener('hashchange', lookSoon, {passive: true});
}

function stopDarkWatch() {
    darkWatchObservers.forEach((observer) => observer.disconnect());
    darkWatchObservers = [];
    if (darkWatchTimer) {
        clearTimeout(darkWatchTimer);
        darkWatchTimer = 0;
    }
    if (darkWatchEvents) {
        removeEventListener('popstate', darkWatchEvents);
        removeEventListener('hashchange', darkWatchEvents);
        darkWatchEvents = null;
    }
}

export function stopDarkRecheck(): void {
    if (darkRecheckTimer) {
        clearTimeout(darkRecheckTimer);
        darkRecheckTimer = 0;
    }
    if (darkRecheckLoadListener) {
        removeEventListener('load', darkRecheckLoadListener);
        darkRecheckLoadListener = null;
    }
    stopDarkWatch();
}

function hasSomeStyle() {
    if (document.querySelector(COLOR_SCHEME_META_SELECTOR) != null) {
        return true;
    }
    if (document.documentElement.style.backgroundColor || (document.body && document.body.style.backgroundColor)) {
        return true;
    }
    for (const style of document.styleSheets) {
        if (style && style.ownerNode && !((style.ownerNode as HTMLElement).classList && (style.ownerNode as HTMLElement).classList.contains('darkreader'))) {
            return true;
        }
    }
    return false;
}

let observer: MutationObserver | null;
let readyStateListener: (() => void) | null;

// the cheap tests come first: this runs on every batch of DOM changes while the page is built, and
// reading scrollHeight forces a layout
function canCheckForStyle() {
    const body = document.body;
    if (!body || body.childElementCount === 0) {
        return false;
    }
    let hasContent = false;
    for (const child of body.children) {
        if (child.tagName !== 'SCRIPT' && child.tagName !== 'STYLE' && child.tagName !== 'LINK') {
            hasContent = true;
            break;
        }
    }
    return hasContent && hasSomeStyle() && body.scrollHeight >= 32 && body.clientHeight >= 32;
}

/**
 * Calls `callback(true)` when the page is dark without the theme. `onTurnedLight` is called, at
 * most once, when a page judged dark turns out light later: after `load` for a verdict taken before
 * it, or when a single-page app navigates to a light view (watchDarkPage).
 */
export function runDarkThemeDetector(callback: (hasDarkTheme: boolean) => void, hints: DetectorHint[], onTurnedLight?: () => void): void {
    stopDarkThemeDetector();
    stopDarkRecheck(); // a new run (a new theme message) replaces whatever was pending
    if (hints && hints.length > 0) {
        const hint = hints[0];
        if (hint.noDarkTheme) {
            callback(false);
            return;
        }
        if (hint.systemTheme && isSystemDarkModeEnabled()) {
            callback(true);
            return;
        }
        detectUsingHint(hint, () => callback(true));
        return;
    }

    if (canCheckForStyle()) {
        runCheck(callback, onTurnedLight);
        return;
    }

    // MyEyes!: the whole tree, not only the root's children: a single-page app builds its page inside
    // the body (#app), and waiting for `load` left an already-dark page themed for the whole load
    observer = new MutationObserver(() => {
        if (canCheckForStyle()) {
            stopDarkThemeDetector();
            runCheck(callback, onTurnedLight);
        }
    });
    // (only while loading: the readystatechange listener below ends the watch at `complete`; a page
    // that is already complete would be checked on every DOM change for as long as it lives)
    observer.observe(document.documentElement, {childList: true, subtree: document.readyState !== 'complete'});

    if (document.readyState !== 'complete') {
        readyStateListener = () => {
            if (document.readyState === 'complete') {
                stopDarkThemeDetector();
                runCheck(callback, onTurnedLight);
            }
        };
        // readystatechange event is not cancellable and does not bubble
        document.addEventListener('readystatechange', readyStateListener);
    }
}

export function stopDarkThemeDetector(): void {
    stopRecheck();
    if (observer) {
        observer.disconnect();
        observer = null;
    }
    if (readyStateListener) {
        document.removeEventListener('readystatechange', readyStateListener);
        readyStateListener = null;
    }
    stopDetectingUsingHint();
}

let hintTargetObserver: MutationObserver;
let hintMatchObserver: MutationObserver;

function detectUsingHint(hint: DetectorHint, success: () => void) {
    stopDetectingUsingHint();

    const matchSelector = (hint.match || []).join(', ');

    function checkMatch(target: Element) {
        if (target.matches?.(matchSelector)) {
            stopDetectingUsingHint();
            success();
            return true;
        }
        return false;
    }

    function setupMatchObserver(target: Element) {
        hintMatchObserver?.disconnect();
        if (checkMatch(target)) {
            return;
        }
        hintMatchObserver = new MutationObserver(() => checkMatch(target));
        hintMatchObserver.observe(target, {attributes: true});
    }

    const target = document.querySelector(hint.target);
    if (target) {
        setupMatchObserver(target);
    } else {
        hintTargetObserver = new MutationObserver((mutations) => {
            const handledTargets = new Set<Node>();
            for (const mutation of mutations) {
                if (handledTargets.has(mutation.target)) {
                    continue;
                }
                handledTargets.add(mutation.target);
                if (mutation.target instanceof Element) {
                    const target = mutation.target.querySelector(hint.target);
                    if (target) {
                        hintTargetObserver.disconnect();
                        setupMatchObserver(target);
                        break;
                    }
                }
            }
        });
        hintTargetObserver.observe(document.documentElement, {childList: true, subtree: true});
    }
}

function stopDetectingUsingHint() {
    hintTargetObserver?.disconnect();
    hintMatchObserver?.disconnect();
}
