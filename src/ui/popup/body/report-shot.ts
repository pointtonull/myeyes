/**
 * MyEyes!: the report's screenshot, redacted (utils/redaction) and put on the
 * clipboard for the user to paste into the GitHub form: a new-issue link cannot
 * carry a picture, and there is no server to hold one (adr/0012).
 */
import {MessageTypeUItoCS} from '../../../utils/message';
import {mergeMaps, redact} from '../../../utils/redaction';
import type {RedactionMap} from '../../../utils/redaction';

/** The form must open even if the page or the capture never answers. */
const TIMEOUT_MS = 5000;

function askMap(tabId: number): Promise<RedactionMap> {
    return new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tabId, {type: MessageTypeUItoCS.REDACTION_MAP}, {frameId: 0}, (map: RedactionMap | null) => {
            const error = chrome.runtime.lastError;
            error || !map ? reject(new Error(error?.message || 'the page cannot be redacted')) : resolve(map);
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

/** Never a picture without the page's boxes: what cannot be redacted is not copied. */
export async function redactedScreenshot(tabId: number): Promise<Blob> {
    const before = await askMap(tabId);
    await assertShowing(tabId);
    const shot = new Image();
    shot.src = await capture();
    await assertShowing(tabId);
    const after = await askMap(tabId);
    await shot.decode();
    const canvas = Object.assign(document.createElement('canvas'), {width: shot.width, height: shot.height});
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(shot, 0, 0);
    redact(ctx, document.createElement('canvas').getContext('2d')!, mergeMaps(before, after));
    return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('no image')), 'image/png'));
}

/**
 * Call it from the click itself: the browser takes a clipboard write only then,
 * so the picture is handed over as a promise. Resolves to whether it was copied.
 */
export function copyRedactedScreenshot(tabId: number, allowed: Promise<boolean>): Promise<boolean> {
    const image = allowed.then((yes) => {
        if (!yes) {
            throw new Error('not allowed');
        }
        return Promise.race([
            redactedScreenshot(tabId),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS)),
        ]);
    });
    // handled by the write below, when there is one
    image.catch(() => {});
    let written: Promise<boolean>;
    try {
        written = navigator.clipboard.write([new ClipboardItem({'image/png': image})]).then(() => true, () => false);
    } catch (err) {
        written = Promise.resolve(false);
    }
    // the form opens even if the clipboard never answers
    const givenUp = allowed.then((yes) => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), yes ? TIMEOUT_MS + 1000 : 0)));
    return Promise.race([written, givenUp]);
}
