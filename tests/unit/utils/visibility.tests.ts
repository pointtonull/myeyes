/**
 * `utils/visibility` holds the dynamic theme back while the page is in a hidden tab and runs it once the
 * tab is shown. A discarded tab that is restored loads hidden and is shown a moment later; the theme
 * message can arrive after that, when every event that says "shown" has already fired.
 *
 * The module reads `document.hidden` once, when it loads, so each test loads a fresh copy
 * against a fake document that is in the state the test needs at that moment.
 */

import type * as Visibility from '../../../src/utils/visibility';

function fakeDocument(hidden: boolean) {
    const doc = Object.assign(new EventTarget(), {hidden});
    const win = new EventTarget();
    Object.assign(globalThis, {document: doc, window: win});
    return {doc, win};
}

async function loadModule(): Promise<typeof Visibility> {
    let loaded!: typeof Visibility;
    await jest.isolateModulesAsync(async () => {
        loaded = await import('../../../src/utils/visibility');
    });
    return loaded;
}

describe('document visibility', () => {
    afterEach(() => {
        delete (globalThis as any).document;
        delete (globalThis as any).window;
    });

    it('is visible for a page that loads in a shown tab', async () => {
        fakeDocument(false);
        const visibility = await loadModule();
        expect(visibility.documentIsVisible()).toBe(true);
    });

    it('is hidden for a page that loads in a hidden tab, until the tab is shown', async () => {
        const {doc} = fakeDocument(true);
        const visibility = await loadModule();
        expect(visibility.documentIsVisible()).toBe(false);
        const callback = jest.fn();
        visibility.setDocumentVisibilityListener(callback);

        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));

        expect(callback).toHaveBeenCalledTimes(1);
        expect(visibility.documentIsVisible()).toBe(true);
    });

    it('is visible when the tab was shown before anyone asked (restored discarded tab)', async () => {
        const {doc, win} = fakeDocument(true);
        const visibility = await loadModule();

        // the tab is shown while the theme message is still on its way: no listener yet, so no one hears it
        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));
        win.dispatchEvent(new Event('focus'));

        expect(visibility.documentIsVisible()).toBe(true);
    });

    it('runs only the latest callback, once, when the listener is set twice while hidden', async () => {
        const {doc, win} = fakeDocument(true);
        const visibility = await loadModule();
        const first = jest.fn();
        const second = jest.fn();
        visibility.setDocumentVisibilityListener(first);
        visibility.setDocumentVisibilityListener(second);

        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));
        // later focus events must not run the theme again: the listener is gone once the tab is shown
        win.dispatchEvent(new Event('focus'));
        win.dispatchEvent(new Event('pageshow'));

        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });

    it('runs the same callback once when it is set twice while hidden', async () => {
        const {doc, win} = fakeDocument(true);
        const visibility = await loadModule();
        const callback = jest.fn();
        visibility.setDocumentVisibilityListener(callback);
        visibility.setDocumentVisibilityListener(callback);

        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));
        win.dispatchEvent(new Event('focus'));

        expect(callback).toHaveBeenCalledTimes(1);
    });

    it('removes every listener, even one set twice', async () => {
        const {doc, win} = fakeDocument(true);
        const visibility = await loadModule();
        const first = jest.fn();
        const second = jest.fn();
        visibility.setDocumentVisibilityListener(first);
        visibility.setDocumentVisibilityListener(second);

        visibility.removeDocumentVisibilityListener();
        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));
        win.dispatchEvent(new Event('focus'));
        win.dispatchEvent(new Event('pageshow'));

        expect(first).not.toHaveBeenCalled();
        expect(second).not.toHaveBeenCalled();
    });

    it('can be set again after it ran or was removed', async () => {
        const {doc} = fakeDocument(true);
        const visibility = await loadModule();
        const first = jest.fn();
        visibility.setDocumentVisibilityListener(first);
        visibility.removeDocumentVisibilityListener();

        const second = jest.fn();
        visibility.setDocumentVisibilityListener(second);
        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));

        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });

    it('stays hidden while the tab is hidden, whatever events arrive', async () => {
        const {win} = fakeDocument(true);
        const visibility = await loadModule();

        win.dispatchEvent(new Event('focus'));

        expect(visibility.documentIsVisible()).toBe(false);
    });
});
