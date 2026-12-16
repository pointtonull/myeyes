import {setInlineStyleValue} from '@plus/dynamic/inject';
import type {Theme} from '../../definitions';
import {forEach, push} from '../../utils/array';
import {INLINE_OVERLAY_ATTR, INLINE_OVERLAY_SELECTOR, overlayCSS} from '../../utils/image-triage';
import {isShadowDomSupported} from '../../utils/platform';
import {throttle} from '../../utils/throttle';
import {getDuration} from '../../utils/time';
import {getAbsoluteURL} from '../../utils/url';
import {iterateShadowHosts, createOptimizedTreeObserver, isReadyStateComplete, addReadyStateCompleteListener, addDOMReadyListener, isDOMReady} from '../utils/dom';
import {logWarn} from '../utils/log';

import {iterateCSSDeclarations} from './css-rules';
import {getImageDetails} from './image';
import {getModifiableCSSDeclaration} from './modify-css';
import type {FilterType} from './modify-css';
import type {CSSVariableModifier, ModifiedVarDeclaration} from './variables';
import {variablesStore} from './variables';

declare const __PLUS__: boolean;

interface Overrides {
    [cssProp: string]: {
        customProp: string;
        cssProp: string;
        dataAttr: string;
    };
}

const overrides: Overrides = {
    'background-color': {
        customProp: '--darkreader-inline-bgcolor',
        cssProp: 'background-color',
        dataAttr: 'data-darkreader-inline-bgcolor',
    },
    'background-image': {
        customProp: '--darkreader-inline-bgimage',
        cssProp: 'background-image',
        dataAttr: 'data-darkreader-inline-bgimage',
    },
    'border-color': {
        customProp: '--darkreader-inline-border',
        cssProp: 'border-color',
        dataAttr: 'data-darkreader-inline-border',
    },
    'border-bottom-color': {
        customProp: '--darkreader-inline-border-bottom',
        cssProp: 'border-bottom-color',
        dataAttr: 'data-darkreader-inline-border-bottom',
    },
    'border-left-color': {
        customProp: '--darkreader-inline-border-left',
        cssProp: 'border-left-color',
        dataAttr: 'data-darkreader-inline-border-left',
    },
    'border-right-color': {
        customProp: '--darkreader-inline-border-right',
        cssProp: 'border-right-color',
        dataAttr: 'data-darkreader-inline-border-right',
    },
    'border-top-color': {
        customProp: '--darkreader-inline-border-top',
        cssProp: 'border-top-color',
        dataAttr: 'data-darkreader-inline-border-top',
    },
    'box-shadow': {
        customProp: '--darkreader-inline-boxshadow',
        cssProp: 'box-shadow',
        dataAttr: 'data-darkreader-inline-boxshadow',
    },
    'color': {
        customProp: '--darkreader-inline-color',
        cssProp: 'color',
        dataAttr: 'data-darkreader-inline-color',
    },
    'fill': {
        customProp: '--darkreader-inline-fill',
        cssProp: 'fill',
        dataAttr: 'data-darkreader-inline-fill',
    },
    'stroke': {
        customProp: '--darkreader-inline-stroke',
        cssProp: 'stroke',
        dataAttr: 'data-darkreader-inline-stroke',
    },
    'outline-color': {
        customProp: '--darkreader-inline-outline',
        cssProp: 'outline-color',
        dataAttr: 'data-darkreader-inline-outline',
    },
    'stop-color': {
        customProp: '--darkreader-inline-stopcolor',
        cssProp: 'stop-color',
        dataAttr: 'data-darkreader-inline-stopcolor',
    },
};

const shorthandOverrides: Overrides = {
    'background': {
        customProp: '--darkreader-inline-bg',
        cssProp: 'background',
        dataAttr: 'data-darkreader-inline-bg',
    },
    'border': {
        customProp: '--darkreader-inline-border-short',
        cssProp: 'border',
        dataAttr: 'data-darkreader-inline-border-short',
    },
    'border-bottom': {
        customProp: '--darkreader-inline-border-bottom-short',
        cssProp: 'border-bottom',
        dataAttr: 'data-darkreader-inline-border-bottom-short',
    },
    'border-left': {
        customProp: '--darkreader-inline-border-left-short',
        cssProp: 'border-left',
        dataAttr: 'data-darkreader-inline-border-left-short',
    },
    'border-right': {
        customProp: '--darkreader-inline-border-right-short',
        cssProp: 'border-right',
        dataAttr: 'data-darkreader-inline-border-right-short',
    },
    'border-top': {
        customProp: '--darkreader-inline-border-top-short',
        cssProp: 'border-top',
        dataAttr: 'data-darkreader-inline-border-top-short',
    },
};

const overridesList = Object.values(overrides);
const normalizedPropList: Record<string, string> = {};
overridesList.forEach(({cssProp, customProp}) => normalizedPropList[customProp] = cssProp);

const INLINE_STYLE_ATTRS = ['style', 'fill', 'stop-color', 'stroke', 'bgcolor', 'color', 'background'];
export const INLINE_STYLE_SELECTOR = INLINE_STYLE_ATTRS.map((attr) => `[${attr}]`).join(', ');

export function getInlineOverrideStyle(): string {
    const allOverrides = overridesList.concat(Object.values(shorthandOverrides));
    return allOverrides.map(({dataAttr, customProp, cssProp}) => {
        return [
            `[${dataAttr}] {`,
            `  ${cssProp}: var(${customProp}) !important;`,
            '}',
        ].join('\n');
    }).concat([
        '[data-darkreader-inline-invert] {',
        '    filter: invert(100%) hue-rotate(180deg);',
        '}',
        // MyEyes!: an inline-style background photo is kept under a dark overlay, shown again
        // on hover / Tab focus (inject/hover-reveal). Last, so it beats an inline box-shadow override
        overlayCSS([INLINE_OVERLAY_SELECTOR]),
    ]).join('\n');
}

function getInlineStyleElements(root: Node) {
    const results: HTMLElement[] = [];
    if (root instanceof Element && root.matches(INLINE_STYLE_SELECTOR)) {
        results.push(root as HTMLElement);
    }
    if (root instanceof Element || (isShadowDomSupported && root instanceof ShadowRoot) || root instanceof Document) {
        push(results, root.querySelectorAll(INLINE_STYLE_SELECTOR));
    }
    return results;
}

const treeObservers = new Map<Node, {disconnect(): void}>();
const attrObservers = new Map<Node, MutationObserver>();

let asyncCancelled = true;

function isAsyncCancelled() {
    return asyncCancelled;
}

export function watchForInlineStyles(
    elementStyleDidChange: (element: HTMLElement) => void,
    shadowRootDiscovered: (root: ShadowRoot) => void,
): void {
    deepWatchForInlineStyles(document, elementStyleDidChange, shadowRootDiscovered);
    iterateShadowHosts(document.documentElement, (host) => {
        deepWatchForInlineStyles(host.shadowRoot!, elementStyleDidChange, shadowRootDiscovered);
    });
}

function deepWatchForInlineStyles(
    root: Document | ShadowRoot,
    elementStyleDidChange: (element: HTMLElement) => void,
    shadowRootDiscovered: (root: ShadowRoot) => void,
): void {
    if (treeObservers.has(root)) {
        treeObservers.get(root)!.disconnect();
        attrObservers.get(root)!.disconnect();
    }

    const discoveredNodes = new WeakSet<Node>();

    function discoverNodes(node: Node) {
        getInlineStyleElements(node).forEach((el: HTMLElement) => {
            if (discoveredNodes.has(el)) {
                return;
            }
            discoveredNodes.add(el);
            elementStyleDidChange(el);
        });
        iterateShadowHosts(node, (n) => {
            if (discoveredNodes.has(n)) {
                return;
            }
            discoveredNodes.add(n);
            shadowRootDiscovered(n.shadowRoot!);
            deepWatchForInlineStyles(n.shadowRoot!, elementStyleDidChange, shadowRootDiscovered);
        });
    }

    const treeObserver = createOptimizedTreeObserver(root, {
        onMinorMutations: (_root, {additions}) => {
            additions.forEach((added) => discoverNodes(added));
            variablesStore.matchVariablesAndDependents();
        },
        onHugeMutations: () => {
            discoverNodes(root);
            variablesStore.matchVariablesAndDependents();
        },
    });
    treeObservers.set(root, treeObserver);

    let attemptCount = 0;
    let start: number | null = null;
    const ATTEMPTS_INTERVAL = getDuration({seconds: 10});
    const RETRY_TIMEOUT = getDuration({seconds: 2});
    const MAX_ATTEMPTS_COUNT = 50;
    let cache: MutationRecord[] = [];
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    // MyEyes!: upstream threw each batch of mutations at `throttle`, which keeps only the arguments of the
    // last call within a frame: a style change delivered in an earlier batch of the same frame was never
    // handled (a lazy loader swapping a tile's placeholder for its photo, whose own replacement then stayed
    // over the photo). So the elements are queued here and the throttled function takes whatever is queued.
    // Capped, because a tab that is never shown has no frames to take them.
    const MAX_QUEUED_STYLE_CHANGES = 1000;
    const queuedStyleChanges = new Set<HTMLElement>();
    const handleQueuedStyleChanges = throttle(() => {
        const targets = Array.from(queuedStyleChanges);
        queuedStyleChanges.clear();
        targets.forEach((target) => elementStyleDidChange(target));
        variablesStore.matchVariablesAndDependents();
    });
    const handleAttributeMutations = (mutations: MutationRecord[]) => {
        mutations.forEach((m) => {
            if (INLINE_STYLE_ATTRS.includes(m.attributeName!)) {
                const target = m.target as HTMLElement;
                // the newest change last, so the oldest ones are what the cap drops
                queuedStyleChanges.delete(target);
                queuedStyleChanges.add(target);
                if (queuedStyleChanges.size > MAX_QUEUED_STYLE_CHANGES) {
                    queuedStyleChanges.delete(queuedStyleChanges.values().next().value!);
                }
            }
        });
        handleQueuedStyleChanges();
    };
    const attrObserver = new MutationObserver((mutations) => {
        if (timeoutId) {
            cache.push(...mutations);
            return;
        }
        attemptCount++;
        const now = Date.now();
        if (start == null) {
            start = now;
        } else if (attemptCount >= MAX_ATTEMPTS_COUNT) {
            if (now - start < ATTEMPTS_INTERVAL) {
                timeoutId = setTimeout(() => {
                    start = null;
                    attemptCount = 0;
                    timeoutId = null;
                    const attributeCache = cache;
                    cache = [];
                    handleAttributeMutations(attributeCache);
                }, RETRY_TIMEOUT);
                cache.push(...mutations);
                return;
            }
            start = now;
            attemptCount = 1;
        }
        handleAttributeMutations(mutations);
    });
    attrObserver.observe(root, {
        attributes: true,
        attributeFilter: INLINE_STYLE_ATTRS.concat(overridesList.map(({dataAttr}) => dataAttr)),
        subtree: true,
    });
    attrObservers.set(root, attrObserver);
}

export function stopWatchingForInlineStyles(): void {
    asyncCancelled = true;
    treeObservers.forEach((o) => o.disconnect());
    attrObservers.forEach((o) => o.disconnect());
    treeObservers.clear();
    attrObservers.clear();
    inlineStringValueCache.clear();
    inlineStyleCache = new WeakMap();
    document.querySelectorAll(INLINE_OVERLAY_SELECTOR).forEach((el) => el.removeAttribute(INLINE_OVERLAY_ATTR));
    svgInversionCache = new WeakSet();
    svgAnalysisConditionCache = new WeakMap();
    resetInlineStyleLoopDetection();
}

let inlineStyleCache = new WeakMap<HTMLElement, string>();
/** MyEyes!: per element, the latest inline background photo analysis (older verdicts are dropped). */
const backgroundPhotoCalls = new WeakMap<HTMLElement, number>();
let svgInversionCache = new WeakSet<SVGSVGElement>();
let svgAnalysisConditionCache = new WeakMap<SVGSVGElement, boolean>();
const themeProps: Array<keyof Theme> = ['brightness', 'contrast', 'grayscale', 'sepia', 'mode'];

function shouldAnalyzeSVGAsImage(svg: SVGSVGElement) {
    if (svgAnalysisConditionCache.has(svg)) {
        return svgAnalysisConditionCache.get(svg);
    }
    const shouldAnalyze = Boolean(
        svg && (
            svg.getAttribute('class')?.includes('logo') ||
            svg.parentElement?.getAttribute('class')?.includes('logo')
        )
    );
    svgAnalysisConditionCache.set(svg, shouldAnalyze);
    return shouldAnalyze;
}

let prevTheme: Theme | null = null;
let themeKey = '';

function getThemeKey(theme: Theme): string {
    if (theme === prevTheme) {
        return themeKey;
    }
    themeKey = '';
    for (let i = 0; i < themeProps.length; i++) {
        const prop = themeProps[i];
        themeKey += `${prop}="${theme[prop]}" `;
    }
    prevTheme = theme;
    return themeKey;
}

function getInlineStyleCacheKey(el: HTMLElement, theme: Theme): string {
    const attrKey = INLINE_STYLE_ATTRS
        .filter((attr) => el.hasAttribute(attr))
        .map((attr) => `${attr}="${el.getAttribute(attr)}"`);
    return `${attrKey} ${getThemeKey(theme)}`;
}

function shouldIgnoreInlineStyle(element: HTMLElement, selectors: string[]): boolean {
    for (let i = 0, len = selectors.length; i < len; i++) {
        const ingnoredSelector = selectors[i];
        if (element.matches(ingnoredSelector)) {
            return true;
        }
    }
    return false;
}

const SMALL_SVG_THRESHOLD = 32;
const svgNodesRoots = new WeakMap<Node, SVGSVGElement | null>();
const svgRootSizeTestResults = new WeakMap<SVGSVGElement, boolean>();

function getSVGElementRoot(svgElement: SVGElement): SVGSVGElement | null {
    if (!svgElement) {
        return null;
    }

    if (svgNodesRoots.has(svgElement)) {
        return svgNodesRoots.get(svgElement)!;
    }

    if (svgElement instanceof SVGSVGElement) {
        return svgElement;
    }

    const parent = svgElement.parentNode as SVGElement;
    const root = getSVGElementRoot(parent!);
    svgNodesRoots.set(svgElement, root);
    return root;
}

const inlineStringValueCache = new Map<string, Map<string, string>>();

const MAX_LOOP_TEARDOWNS = 10;
const inlineStyleParents = new Map<HTMLElement, Node>();
let parentTeardownCounts = new WeakMap<Node, number>();

function trackInlineStyleTeardown(element: HTMLElement): void {
    const parent = element.parentNode;
    if (!parent) {
        return;
    }
    if (inlineStyleParents.size === 0) {
        queueMicrotask(checkForTeardown);
    }
    inlineStyleParents.set(element, parent);
}

function checkForTeardown() {
    inlineStyleParents.forEach((parent, element) => {
        if (element.isConnected || !parent.isConnected) {
            return;
        }
        const count = (parentTeardownCounts.get(parent) ?? 0) + 1;
        parentTeardownCounts.set(parent, count);
        if (count === MAX_LOOP_TEARDOWNS) {
            logWarn('Inline style change causes DOM teardown. Suspending changes for the container', parent);
        }
    });
    inlineStyleParents.clear();
}

function parentHadTeardown(element: HTMLElement): boolean {
    const parent = element.parentNode;
    if (!parent) {
        return true;
    }
    return (parentTeardownCounts.get(parent) ?? 0) >= MAX_LOOP_TEARDOWNS;
}

function resetInlineStyleLoopDetection() {
    inlineStyleParents.clear();
    parentTeardownCounts = new WeakMap();
}

export function overrideInlineStyle(element: HTMLElement, theme: Theme, ignoreInlineSelectors: string[], ignoreImageSelectors: string[]): void {
    if (parentHadTeardown(element)) {
        return;
    }

    // ProseMirror editor rebuilds entire HTML after style changes
    if (element.parentElement?.dataset.nodeViewContent) {
        return;
    }

    const cacheKey = getInlineStyleCacheKey(element, theme);
    if (cacheKey === inlineStyleCache.get(element)) {
        return;
    }

    const unsetProps = new Set(Object.keys(overrides));
    let sawBackgroundPhoto = false;

    function overrideValue(
        sourceAttr: string,
        sourceCSSProp: string,
        targetCSSProp: string,
        modifierCSSProp: string,
        srcVal: string,
        cssVal: string,
        // MyEyes!: what to do with the element itself when its background image needs a filter,
        // and what to do once that is known (for an inline background photo: see overrideBackgroundPhoto)
        pushElementFilter: ((type: FilterType) => void) | null = null,
        onSettled: (() => void) | null = null,
        // MyEyes!: false once a newer value (or none) replaced this one, so a verdict that answers late is not written
        isCurrent: (() => boolean) | null = null,
    ) {
        if (sourceAttr !== 'style' && cssVal.includes('var(')) {
            variablesStore.addVarDependantForMatching(modifierCSSProp, cssVal);
        }

        const cachedStringValue = inlineStringValueCache.get(modifierCSSProp)?.get(cssVal);
        if (cachedStringValue) {
            setStaticValue(cachedStringValue);
            onSettled?.();
            return;
        }

        asyncCancelled = false;
        const mod = getModifiableCSSDeclaration(
            modifierCSSProp,
            cssVal,
            {style: element.style} as CSSStyleRule,
            variablesStore,
            ignoreImageSelectors,
            isAsyncCancelled,
            pushElementFilter,
        );
        if (!mod) {
            onSettled?.();
            return;
        }

        function setStaticValue(value: string) {
            if (__PLUS__) {
                setInlineStyleValue(element, sourceAttr, sourceCSSProp, targetCSSProp, srcVal, value);
                return;
            }

            const {customProp, dataAttr} = overrides[targetCSSProp] ?? shorthandOverrides[targetCSSProp];
            element.style.setProperty(customProp, value);
            if (!element.hasAttribute(dataAttr)) {
                element.setAttribute(dataAttr, '');
            }
            trackInlineStyleTeardown(element);
            unsetProps.delete(targetCSSProp);
        }

        function setVarDeclaration(mod: ReturnType<CSSVariableModifier>) {
            let prevDeclarations: ModifiedVarDeclaration[] = [];

            function setProps(declarations: ModifiedVarDeclaration[]) {
                prevDeclarations.forEach(({property}) => {
                    element.style.removeProperty(property);
                });
                declarations.forEach(({property, value}) => {
                    if (!(value instanceof Promise)) {
                        if (__PLUS__) {
                            setInlineStyleValue(element, sourceAttr, sourceCSSProp, property, srcVal, value);
                            return;
                        }
                        element.style.setProperty(property, value);
                    }
                });
                prevDeclarations = declarations;
            }

            setProps(mod.declarations);
            mod.onTypeChange.addListener(setProps);
        }

        function setAsyncValue(promise: Promise<string | null>, sourceValue: string) {
            promise.then((value) => {
                if (isCurrent && !isCurrent()) {
                    // a lazy-loaded tile swaps its placeholder for the photo: the placeholder's answer (a solid
                    // colour, an inverted copy) may arrive after the photo's, and would pin itself over the photo
                    return;
                }
                if (value && targetCSSProp === 'background' && value.startsWith('var(--darkreader-bg--')) {
                    setStaticValue(value);
                }
                if (value && targetCSSProp === 'background-image') {
                    if ((element === document.documentElement || element === document.body) && value === sourceValue) {
                        // Remove big bright backgrounds from root or body
                        value = 'none';
                    }
                    setStaticValue(value);
                }
                inlineStyleCache.set(element, getInlineStyleCacheKey(element, theme));
                onSettled?.();
            }, () => onSettled?.());
        }

        const value = typeof mod.value === 'function' ? mod.value(theme) : mod.value;
        if (typeof value === 'string') {
            setStaticValue(value);
            if (!inlineStringValueCache.has(modifierCSSProp)) {
                inlineStringValueCache.set(modifierCSSProp, new Map());
            }
            inlineStringValueCache.get(modifierCSSProp)!.set(cssVal, value);
            onSettled?.();
        } else if (value instanceof Promise) {
            setAsyncValue(value, cssVal);
        } else if (typeof value === 'object') {
            setVarDeclaration(value);
            onSettled?.();
        }
    }

    /**
     * MyEyes!: a light photo set as an inline-style background gets what a stylesheet rule's one
     * does: a dark overlay, shown again on hover / Tab focus. A rule has a selector to overlay; an
     * inline style has only its element, so the element is marked (INLINE_OVERLAY_ATTR, styled by
     * getInlineOverrideStyle) once the image is known to be a photo, and unmarked when the new
     * verdict is not (the mark stays meanwhile: dark is the safe side).
     */
    function overrideBackgroundPhoto(value: string) {
        sawBackgroundPhoto = true;
        // a verdict that comes back after the style changed again is stale: whether the change was already
        // handled (a newer call) or is still waiting to be (the element's background is no longer `value`).
        // The second matters: a stale verdict that is written also stamps the element's cache with its
        // current style, which already holds the new background, so the change is then skipped as cached
        // and the verdict of the old background (a lazy tile's placeholder) stays over the photo.
        const call = (backgroundPhotoCalls.get(element) ?? 0) + 1;
        backgroundPhotoCalls.set(element, call);
        const isCurrent = () => backgroundPhotoCalls.get(element) === call &&
            element.style.getPropertyValue('background-image').trim() === value;
        let overlaid = false;
        overrideValue('style', 'background-image', 'background-image', 'background-image', value, value, (type) => {
            if (type === 'overlay' && isCurrent()) {
                overlaid = true;
                if (!element.hasAttribute(INLINE_OVERLAY_ATTR)) {
                    element.setAttribute(INLINE_OVERLAY_ATTR, '');
                }
            }
        }, () => {
            if (!overlaid && isCurrent()) {
                element.removeAttribute(INLINE_OVERLAY_ATTR);
            }
        }, isCurrent);
    }

    if (ignoreInlineSelectors.length > 0) {
        if (shouldIgnoreInlineStyle(element, ignoreInlineSelectors)) {
            unsetProps.forEach((cssProp) => {
                element.removeAttribute(overrides[cssProp].dataAttr);
            });
            return;
        }
    }

    const isSVGElement = element instanceof SVGElement;
    const svg = isSVGElement ? element.ownerSVGElement ?? (element instanceof SVGSVGElement ? element : null) : null;
    if (isSVGElement && theme.mode === 1 && svg) {
        if (svgInversionCache.has(svg)) {
            return;
        }
        if (shouldAnalyzeSVGAsImage(svg)) {
            svgInversionCache.add(svg);
            const analyzeSVGAsImage = () => {
                let svgString = svg.outerHTML;
                svgString = svgString.replaceAll('<style class="darkreader darkreader--sync" media="screen"></style>', '');
                const dataURL = `data:image/svg+xml;base64,${btoa(svgString)}`;
                getImageDetails(dataURL).then((details) => {
                    if (
                        (details.isDark && details.isTransparent) ||
                        (details.isLarge && details.isLight && !details.isTransparent)
                    ) {
                        svg.setAttribute('data-darkreader-inline-invert', '');
                    } else {
                        svg.removeAttribute('data-darkreader-inline-invert');
                    }
                });
            };
            analyzeSVGAsImage();
            if (!isDOMReady()) {
                addDOMReadyListener(analyzeSVGAsImage);
            }
            return;
        }
    }

    if (element.hasAttribute('bgcolor')) {
        const attrValue = element.getAttribute('bgcolor')!;
        let value = attrValue;
        if (value.match(/^[0-9a-f]{3}$/i) || value.match(/^[0-9a-f]{6}$/i)) {
            value = `#${value}`;
        }
        overrideValue('bgcolor', '', 'background-color', 'background-color', attrValue, value);
    }

    if (
        (element === document.documentElement || element === document.body) &&
        element.hasAttribute('background') &&
        element.getAttribute('background') !== ''
    ) {
        const url = getAbsoluteURL(location.href, element.getAttribute('background') ?? '');
        const value = `url("${url}")`;
        overrideValue('background', '', 'background-image', 'background-image', url, value);
    }

    // We can catch some link elements here, that are from `<link rel="mask-icon" color="#000000">`.
    // It's valid HTML code according to the specs, https://html.spec.whatwg.org/#attr-link-color
    // We don't want to touch such links, as it cause weird browser behavior (silent DOMException).
    if (element.hasAttribute('color') && (element as HTMLLinkElement).rel !== 'mask-icon') {
        const attrValue = element.getAttribute('color')!;
        let value = attrValue;
        if (value.match(/^[0-9a-f]{3}$/i) || value.match(/^[0-9a-f]{6}$/i)) {
            value = `#${value}`;
        } else if (value.match(/^#?[0-9a-f]{4}$/i)) {
            const hex = value.startsWith('#') ? value.substring(1) : value;
            value = `#${hex}00`;
        }
        overrideValue('color', '', 'color', 'color', attrValue, value);
    }

    if (isSVGElement) {
        if (element.hasAttribute('fill')) {
            const value = element.getAttribute('fill')!;
            if (value !== 'none' && value !== 'currentColor') {
                if (!(element instanceof SVGTextElement)) {
                    // getBoundingClientRect forces a layout change. And when it happens and
                    // the DOM is not in the `complete` readystate, it will cause the layout to be drawn
                    // and it will cause a layout of unstyled content which results in white flashes.
                    // Therefore, check if the DOM is at the `complete` readystate.
                    const handleSVGElement = () => {
                        let isSVGSmall = false;
                        const root = getSVGElementRoot(element);
                        if (!root) {
                            return;
                        }
                        if (svgRootSizeTestResults.has(root)) {
                            isSVGSmall = svgRootSizeTestResults.get(root)!;
                        } else {
                            const svgBounds = root.getBoundingClientRect();
                            isSVGSmall = svgBounds.width * svgBounds.height <= SMALL_SVG_THRESHOLD ** 2;
                            svgRootSizeTestResults.set(root, isSVGSmall);
                        }
                        let isBg: boolean;
                        if (isSVGSmall) {
                            isBg = false;
                        } else {
                            const {width, height} = element.getBoundingClientRect();
                            isBg = (width > SMALL_SVG_THRESHOLD || height > SMALL_SVG_THRESHOLD);
                        }
                        overrideValue('fill', '', 'fill', isBg ? 'background-color' : 'color', value, value);
                    };

                    if (isReadyStateComplete()) {
                        handleSVGElement();
                    } else {
                        addReadyStateCompleteListener(handleSVGElement);
                    }
                } else {
                    overrideValue('fill', '', 'fill', 'color', value, value);
                }
            }
        }
        if (element.hasAttribute('stop-color')) {
            const value = element.getAttribute('stop-color')!;
            overrideValue('stop-color', '', 'stop-color', 'background-color', value, value);
        }
    }

    if (element.hasAttribute('stroke')) {
        const value = element.getAttribute('stroke')!;
        const cssProp = element instanceof SVGLineElement || element instanceof SVGTextElement ? 'border-color' : 'color';
        overrideValue('stroke', '', 'stroke', cssProp, value, value);
    }

    element.style && iterateCSSDeclarations(element.style, (property, value) => {
        // Upstream ignores background images here (possible performance issues and complexity
        // of handling async requests), apart from <html> and <body>. MyEyes! also analyses the
        // others, but only to overlay a light photo (overrideBackgroundPhoto): nothing else of
        // the image is rewritten, so the cost is one cached analysis per distinct image.
        if (property === 'background-image' && value.includes('url')) {
            if (element === document.documentElement || element === document.body) {
                overrideValue('style', property, property, property, value, value);
            } else {
                overrideBackgroundPhoto(value);
            }
            return;
        }
        if (overrides.hasOwnProperty(property) || (property.startsWith('--') && !normalizedPropList[property])) {
            overrideValue('style', property, property, property, value, value);
        } else if (shorthandOverrides[property] && value.includes('var(')) {
            overrideValue('style', property, property, property, value, value);
        } else {
            const overriddenProp = normalizedPropList[property];
            if (overriddenProp &&
                (!element.style.getPropertyValue(overriddenProp) && !element.hasAttribute(overriddenProp))) {
                if (overriddenProp === 'background-color' && element.hasAttribute('bgcolor')) {
                    return;
                }
                element.style.setProperty(property, '');
            }
        }
    });

    if (element.style && element instanceof SVGTextElement && element.style.fill) {
        const value = element.style.getPropertyValue('fill');
        overrideValue('style', 'fill', 'fill', 'color', value, value);
    }

    if (element.getAttribute('style')?.includes('--')) {
        variablesStore.addInlineStyleForMatching(element.style);
    }

    forEach(unsetProps, (cssProp) => {
        element.removeAttribute(overrides[cssProp].dataAttr);
    });
    if (!sawBackgroundPhoto) {
        // the style no longer has a background photo (it was changed or removed)
        backgroundPhotoCalls.delete(element);
        element.removeAttribute(INLINE_OVERLAY_ATTR);
    }
    inlineStyleCache.set(element, getInlineStyleCacheKey(element, theme));
}
