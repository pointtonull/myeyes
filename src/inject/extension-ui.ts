import {REVERSE_FILTER} from '../generators/css-filter';
import {ThemeEngine} from '../generators/theme-engines';

import {shadowRootOf} from './redaction-map';

/**
 * MyEyes! Filter+: another add-on's own controls keep their colours. Filter+ inverts the whole page,
 * so what an add-on draws on top of it comes out inverted too: 1Password's dark pill in a field turns
 * light grey and its dark "sign in" popover white, for a user whose browser asks pages for dark. The
 * add-on has already picked the colours for this page (its own theme, from the browser's colour
 * scheme), so they are shown as they are: the same re-invert a picture gets.
 *
 * It cannot go on the add-on's host element. 1Password puts `all: initial !important` on its hosts
 * from a user-origin stylesheet (`scripting.insertCSS`), which an author rule never beats; and a
 * filter on a host would also become the containing block of the fixed button inside it, moving
 * the button. So the rule goes inside each host's shadow root (closed: `shadowRootOf` reaches it
 * from a content script), on the leaf that paints: the field button and the iframes that hold the
 * popover, the autofill menu and the notifications. The hosts are made when a field is focused or a
 * popover opens, so they are watched for.
 *
 * The popover is in the top layer, and whether the page's filter reaches it depends on where the engine
 * puts that filter (checked in Firefox 162): one on `html` reaches the top layer, one on `body` does
 * not. Filter+ (CSS filter) is on `html`, so everything is re-inverted. The older SVG filter is on `body`
 * in Firefox (which sends it as a CSS filter too, `ADD_CSS_FILTER`): the button is inverted there, a
 * popover is not, so a re-invert would turn it white. Where it is not known to reach the top layer
 * (that one, and Chrome, which was not measured) a leaf inside a host that is `:popover-open` is left
 * as it is: no worse than before the fix, never white.
 *
 * Only the filter engines run this; Dynamic changes colours on the page's own elements and leaves
 * these alone. Only 1Password's hosts are known: another add-on's would need its own entry in `HOSTS`.
 */

/** Whether the page's filter is known to reach the top layer: only the CSS filter, in Firefox (on `html`). */
export function filterReachesTopLayer(engine: ThemeEngine | undefined, firefox: boolean): boolean {
    return firefox && engine === ThemeEngine.cssFilter;
}

const HOSTS = ['button', 'menu', 'notification', 'modal', 'uso'].map((part) => `com-1password-${part}`);
const HOST_SELECTOR = HOSTS.join(', ');
const STYLE_CLASS = 'darkreader darkreader--myeyes-extension-ui';
const REVERSE = `filter: ${REVERSE_FILTER} !important;`;

export function extensionUiCSS(reachesTopLayer: boolean): string {
    if (reachesTopLayer) {
        return `#op-button, iframe { ${REVERSE} }`;
    }
    // two rules, not one list: a browser that does not know `:popover-open` drops only the second
    return `#op-button { ${REVERSE} }\n:host(:not(:popover-open)) iframe { ${REVERSE} }`;
}

interface Styled {
    style: HTMLStyleElement;
    guard: MutationObserver;
}

let watcher: MutationObserver | null = null;
let running: boolean | null = null; // the argument of the run in force; null when stopped
const styled = new Map<ShadowRoot, Styled>();

function place(root: ShadowRoot, style: HTMLStyleElement) {
    if (style.parentNode !== root) {
        root.append(style);
    }
}

function restyle(host: Element) {
    const root = shadowRootOf(host);
    if (!root || styled.has(root)) {
        return;
    }
    const style = document.createElement('style');
    style.className = STYLE_CLASS;
    style.textContent = extensionUiCSS(running!);
    place(root, style);
    // the add-on may clear its root and rebuild it: the rule has to survive that
    const guard = new MutationObserver(() => place(root, style));
    guard.observe(root, {childList: true});
    styled.set(root, {style, guard});
}

function scan(node: Node) {
    if (!(node instanceof Element)) {
        return;
    }
    if (node.matches(HOST_SELECTOR)) {
        restyle(node);
    }
    node.querySelectorAll(HOST_SELECTOR).forEach(restyle);
}

export function runExtensionUi(reachesTopLayer: boolean): void {
    if (running === reachesTopLayer) {
        return;
    }
    stopExtensionUi(); // another engine's rule is in the roots
    running = reachesTopLayer;
    scan(document.documentElement);
    watcher = new MutationObserver((records) => {
        for (const record of records) {
            record.addedNodes.forEach(scan);
        }
    });
    watcher.observe(document.documentElement, {childList: true, subtree: true});
}

export function stopExtensionUi(): void {
    watcher?.disconnect();
    watcher = null;
    running = null;
    styled.forEach(({style, guard}) => {
        guard.disconnect();
        style.remove();
    });
    styled.clear();
}
