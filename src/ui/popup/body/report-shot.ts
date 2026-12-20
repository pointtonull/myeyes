/**
 * MyEyes!: what a report takes from the page: the redacted screenshot
 * (utils/redaction, adr/0012) and the style list (inject/style-list, adr/0013).
 * Both are made while the popup is open, with the reported tab still showing, and
 * stay on the device until the report page sends them.
 */
import {MessageTypeUItoCS} from '../../../utils/message';
import {mergeMaps, redact} from '../../../utils/redaction';
import type {RedactionMap} from '../../../utils/redaction';

/** The report page must open even if the page or the capture never answers. */
const TIMEOUT_MS = 5000;

function askPage<T>(tabId: number, type: MessageTypeUItoCS): Promise<T> {
    return new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tabId, {type}, {frameId: 0}, (answer: T | null) => {
            const error = chrome.runtime.lastError;
            error || answer == null ? reject(new Error(error?.message || 'the page did not answer')) : resolve(answer);
        });
    });
}

function capture(): Promise<string> {
    return new Promise((resolve, reject) => {
        chrome.tabs.captureVisibleTab({format: 'png'}, (url: string) => {
            const error = chrome.runtime.lastError;
            error || !url ? reject(new Error(error?.message || 'capture failed')) : resolve(url);
        });
    });
}

/**
 * The browser shoots whichever tab is showing. Were that not the mapped one, its
 * words would go out under another page's boxes.
 */
function assertShowing(tabId: number): Promise<void> {
    return new Promise((resolve, reject) => {
        chrome.tabs.query({active: true, currentWindow: true}, ([tab]) => {
            tab?.id === tabId ? resolve() : reject(new Error('another tab is showing'));
        });
    });
}

/** Never a picture without the page's boxes: what cannot be redacted is not kept. */
export async function redactedScreenshot(tabId: number): Promise<string> {
    const before = await askPage<RedactionMap>(tabId, MessageTypeUItoCS.REDACTION_MAP);
    await assertShowing(tabId);
    const shot = new Image();
    shot.src = await capture();
    await assertShowing(tabId);
    const after = await askPage<RedactionMap>(tabId, MessageTypeUItoCS.REDACTION_MAP);
    await shot.decode();
    const canvas = Object.assign(document.createElement('canvas'), {width: shot.width, height: shot.height});
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(shot, 0, 0);
    redact(ctx, document.createElement('canvas').getContext('2d')!, mergeMaps(before, after));
    return canvas.toDataURL('image/png');
}

/** null for whatever fails or takes too long. */
function orNothing(promise: Promise<string>): Promise<string | null> {
    return Promise.race([
        promise.catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS)),
    ]);
}

export async function takeFromPage(tabId: number): Promise<{screenshot: string | null; styles: string | null}> {
    // one after the other: reading the styles switches the theme off for an
    // instant, which must not run into the capture
    const screenshot = await orNothing(redactedScreenshot(tabId));
    const styles = await orNothing(askPage<string>(tabId, MessageTypeUItoCS.STYLE_LIST));
    return {screenshot, styles};
}
