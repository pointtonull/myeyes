/**
 * The following code contains a workaround for extensions designed to prevent page from knowing when it is hidden
 * GitHub issue: https://github.com/darkreader/darkreader/issues/10004
 * GitHub PR: https://github.com/darkreader/darkreader/pull/10047
 *
 * Due to the intentional breakage introduced by these extensions, this utility might incorrectly report that document
 * is visible while it is not, but it will never report document as hidden while it is visible.
 *
 * This code exploits the fact that most such extensions block only a subset of Page Lifecycle API,
 * which notifies page of being hidden but not of being shown, while Dark Reader really cares only about
 * page being shown.
 * Specifically:
 *  - extensions block visibilitychange and blur event
 *  - extensions do not block focus event; browsers deliver focus event when user switches to
 *    a previously hidden tab or previously hidden window (assuming DevTools are closed so window gets the focus)
 *    if document has focus, then we can assume that it is visible
 *  - some extensions overwrite document.hidden but not document.visibilityState
 *  - Firefox has a bug: if extension overwrites document.hidden and document.visibilityState via Object.defineProperty,
 *    then Firefox will reset them to true and 'hidden' when tab is activated, but document.hasFocus() will be true
 *  - Safari supports document.visibilityState === 'prerender' which makes document.hidden === true even when document
 *    is visible to the user
 *
 * Note: This utility supports adding only one callback since currently calling code sets only one listener and Firefox
 * has issues optimizing code with multiple callbacks stored in array or in a set.
 */

let documentVisibilityListener: (() => void) | null = null;

let documentIsVisible_ = !document.hidden;

// TODO: use EventListenerOptions class once it is updated
const listenerOptions: any = {
    capture: true,
    passive: true,
};

function watchForDocumentVisibility(): void {
    document.addEventListener('visibilitychange', documentVisibilityListener!, listenerOptions);
    window.addEventListener('pageshow', documentVisibilityListener!, listenerOptions);
    window.addEventListener('focus', documentVisibilityListener!, listenerOptions);
}

function stopWatchingForDocumentVisibility(): void {
    document.removeEventListener('visibilitychange', documentVisibilityListener!, listenerOptions);
    window.removeEventListener('pageshow', documentVisibilityListener!, listenerOptions);
    window.removeEventListener('focus', documentVisibilityListener!, listenerOptions);
}

export function setDocumentVisibilityListener(callback: () => void): void {
    // MyEyes!: a second call used to replace the stored closure and keep the first one registered
    // (`alreadyWatching`). `remove` can only take off the stored closure, so the first one stayed on
    // the document and the window for good, and re-ran its callback (the theme) on every later focus.
    // The registered listener and the stored one must be the same function: take the old one off first.
    if (documentVisibilityListener) {
        stopWatchingForDocumentVisibility();
    }
    documentVisibilityListener = () => {
        if (!document.hidden) {
            removeDocumentVisibilityListener();
            callback();
            documentIsVisible_ = true;
        }
    };
    watchForDocumentVisibility();
}

export function removeDocumentVisibilityListener(): void {
    stopWatchingForDocumentVisibility();
    documentVisibilityListener = null;
}

export function documentIsVisible(): boolean {
    // MyEyes!: the flag above is read when the script loads and moved only by the listener, which exists
    // only once a theme message has come. A page that loads in a hidden tab and is shown before that
    // (a restored discarded tab, whose theme message comes late) was never told, so the engine would wait
    // for a "shown" event that had already gone by and the page stayed half drawn until a reload.
    // Asking the document now cannot report hidden while the tab is shown, which is this file's contract.
    if (!documentIsVisible_ && !document.hidden) {
        documentIsVisible_ = true;
    }
    return documentIsVisible_;
}
