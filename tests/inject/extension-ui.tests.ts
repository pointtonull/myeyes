import {runExtensionUi, stopExtensionUi} from '../../src/inject/extension-ui';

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
        runExtensionUi();
        expect(filterOf(root.querySelector('#op-button')!)).toBe(REVERSED);
    });

    it('re-inverts what a host gets later: the host, then its button and popover iframe', async () => {
        runExtensionUi();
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
        runExtensionUi();
        const wrapper = document.createElement('dialog');
        const root = host('com-1password-menu', wrapper);
        document.body.append(wrapper);
        await next();
        add(root, '<iframe id="op-menu"></iframe>');
        expect(filterOf(root.querySelector('iframe')!)).toBe(REVERSED);
    });

    it('puts the rule back when the add-on clears its root', async () => {
        runExtensionUi();
        const root = host();
        await next();
        root.replaceChildren();
        await next();
        add(root, '<button id="op-button">1</button>');
        expect(filterOf(root.querySelector('#op-button')!)).toBe(REVERSED);
    });

    it('styles a root once, however often its host is added', async () => {
        runExtensionUi();
        const root = host();
        await next();
        const el = root.host;
        el.remove();
        document.body.append(el);
        await next();
        expect(root.querySelectorAll('style.darkreader--myeyes-extension-ui').length).toBe(1);
    });

    it('leaves other elements, and other add-ons, alone', async () => {
        runExtensionUi();
        const other = host('com-other-button');
        add(other, '<iframe></iframe>');
        const page = document.createElement('iframe');
        document.body.append(page);
        await next();
        expect(filterOf(other.querySelector('iframe')!)).toBe('none');
        expect(filterOf(page)).toBe('none');
    });

    it('takes the rule away when Filter+ stops', async () => {
        runExtensionUi();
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
