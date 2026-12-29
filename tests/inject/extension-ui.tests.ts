import {ThemeEngine} from '../../src/generators/theme-engines';
import {filterReachesTopLayer, runExtensionUi, stopExtensionUi} from '../../src/inject/extension-ui';

// Filter+: 1Password's own controls keep their colours (src/inject/extension-ui.ts). The page here
// cannot reach a closed root as a content script does, so the hosts get an open one; the code under
// test asks for the root the same way either way.

const next = () => new Promise<void>((resolve) => setTimeout(resolve));

function host(tag = 'com-1password-button', parent: Element = document.body): ShadowRoot {
    const el = document.createElement(tag);
    const root = el.attachShadow({mode: 'open'});
    parent.append(el);
    return root;
}

// not `innerHTML +=`: that would rebuild the rule's own <style> too
function add(root: ShadowRoot, html: string) {
    const template = document.createElement('template');
    template.innerHTML = html;
    root.append(template.content);
}

const filterOf = (el: Element) => getComputedStyle(el).filter;
const REVERSED = 'invert(1) hue-rotate(180deg)';

beforeEach(() => {
    document.body.innerHTML = '';
});

afterEach(() => {
    stopExtensionUi();
    document.body.innerHTML = '';
});

describe('MyEyes! extension UI under Filter+', () => {
    it('re-inverts the field button of a host that is already there', () => {
        const root = host();
        add(root, '<button id="op-button">1</button>');
        runExtensionUi(true);
        expect(filterOf(root.querySelector('#op-button')!)).toBe(REVERSED);
    });

    it('re-inverts what a host gets later: the host, then its button and popover iframe', async () => {
        runExtensionUi(true);
        const root = host('com-1password-uso');
        await next();
        add(root, '<iframe id="op-universal-sign-on"></iframe>');
        const button = host();
        await next();
        add(button, '<button id="op-button">1</button>');
        expect(filterOf(root.querySelector('iframe')!)).toBe(REVERSED);
        expect(filterOf(button.querySelector('#op-button')!)).toBe(REVERSED);
    });

    it('finds a host inside something added later', async () => {
        runExtensionUi(true);
        const wrapper = document.createElement('dialog');
        const root = host('com-1password-menu', wrapper);
        document.body.append(wrapper);
        await next();
        add(root, '<iframe id="op-menu"></iframe>');
        expect(filterOf(root.querySelector('iframe')!)).toBe(REVERSED);
    });

    it('puts the rule back when the add-on clears its root', async () => {
        runExtensionUi(true);
        const root = host();
        await next();
        root.replaceChildren();
        await next();
        add(root, '<button id="op-button">1</button>');
        expect(filterOf(root.querySelector('#op-button')!)).toBe(REVERSED);
    });

    it('styles a root once, however often its host is added', async () => {
        runExtensionUi(true);
        const root = host();
        await next();
        const el = root.host;
        el.remove();
        document.body.append(el);
        await next();
        expect(root.querySelectorAll('style.darkreader--myeyes-extension-ui').length).toBe(1);
    });

    it('leaves other elements, and other add-ons, alone', async () => {
        runExtensionUi(true);
        const other = host('com-other-button');
        add(other, '<iframe></iframe>');
        const page = document.createElement('iframe');
        document.body.append(page);
        await next();
        expect(filterOf(other.querySelector('iframe')!)).toBe('none');
        expect(filterOf(page)).toBe('none');
    });

    it('takes the rule away when Filter+ stops', async () => {
        runExtensionUi(true);
        const root = host();
        add(root, '<button id="op-button">1</button>');
        await next();
        stopExtensionUi();
        expect(root.querySelector('style')).toBeNull();
        expect(filterOf(root.querySelector('#op-button')!)).toBe('none');
        // and nothing new is styled afterwards
        const later = host('com-1password-modal');
        await next();
        expect(later.querySelector('style')).toBeNull();
    });
});

describe('MyEyes! extension UI: does the page filter reach the top layer', () => {
    it('is known only for the CSS filter in Firefox', () => {
        expect(filterReachesTopLayer(ThemeEngine.cssFilter, true)).toBe(true);
        // Firefox sends the SVG filter as a CSS filter on body, which does not reach it
        expect(filterReachesTopLayer(ThemeEngine.svgFilter, true)).toBe(false);
        // not measured in Chrome
        expect(filterReachesTopLayer(ThemeEngine.cssFilter, false)).toBe(false);
        expect(filterReachesTopLayer(ThemeEngine.svgFilter, false)).toBe(false);
        expect(filterReachesTopLayer(undefined, true)).toBe(false);
    });
});

// a filter on `body` (the SVG filter in Firefox), or one not known to reach the top layer
describe('MyEyes! extension UI with a filter that may not reach the top layer', () => {
    it('re-inverts the button and an iframe in the page, and leaves a popover alone', async () => {
        runExtensionUi(false);
        const button = host();
        add(button, '<button id="op-button">1</button>');
        const menu = host('com-1password-menu');
        add(menu, '<iframe id="op-menu"></iframe>');
        const popover = host('com-1password-uso');
        popover.host.setAttribute('popover', 'manual');
        (popover.host as HTMLElement).showPopover();
        add(popover, '<iframe id="op-universal-sign-on"></iframe>');
        await next();
        expect(popover.host.matches(':popover-open')).toBe(true);
        expect(filterOf(button.querySelector('#op-button')!)).toBe(REVERSED);
        expect(filterOf(menu.querySelector('iframe')!)).toBe(REVERSED);
        expect(filterOf(popover.querySelector('iframe')!)).toBe('none');
    });

    it('follows a popover that is closed again', async () => {
        runExtensionUi(false);
        const popover = host('com-1password-uso');
        popover.host.setAttribute('popover', 'manual');
        add(popover, '<iframe id="op-universal-sign-on"></iframe>');
        await next();
        (popover.host as HTMLElement).showPopover();
        expect(filterOf(popover.querySelector('iframe')!)).toBe('none');
        (popover.host as HTMLElement).hidePopover();
        expect(filterOf(popover.querySelector('iframe')!)).toBe(REVERSED);
    });

    it('changes the rules when the engine changes', async () => {
        runExtensionUi(false);
        const popover = host('com-1password-uso');
        popover.host.setAttribute('popover', 'manual');
        (popover.host as HTMLElement).showPopover();
        add(popover, '<iframe></iframe>');
        await next();
        expect(filterOf(popover.querySelector('iframe')!)).toBe('none');
        runExtensionUi(true);
        expect(popover.querySelectorAll('style').length).toBe(1);
        expect(filterOf(popover.querySelector('iframe')!)).toBe(REVERSED);
    });
});
