/* tools/redaction_check.py: shoots each page with the real modules and compares the pairs. */
import {redactedScreenshot} from './ui/popup/body/report-shot';

const shots = {};

/** The same made-up words in both shots of a pair. */
function seed() {
    let a = 7;
    Math.random = () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

async function pixels(url) {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height});
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height);
}

/** How many pixels differ, and in which 32 px squares. */
function differing(a, b, tolerance) {
    if (a.width !== b.width || a.height !== b.height) {
        return {count: a.width * a.height, at: ['sizes differ']};
    }
    let count = 0;
    const at = new Set();
    for (let i = 0; i < a.data.length; i += 4) {
        if (Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) > tolerance) {
            count++;
            const x = (i / 4) % a.width;
            const y = Math.floor(i / 4 / a.width);
            at.add(`${x - x % 32},${y - y % 32}`);
        }
    }
    return {count, at: Array.from(at).slice(0, 12)};
}

const dataURL = (blob) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
});

console.log('redaction check: background up');

// the first page is usually open before the add-on is installed
chrome.tabs.query({}, (tabs) => tabs.filter((tab) => tab.url.startsWith('http://127.0.0.1')).forEach((tab) => chrome.tabs.reload(tab.id)));

chrome.runtime.onMessage.addListener(async (message, sender) => {
    if (!message.ready) {
        return;
    }
    const params = new URLSearchParams(message.ready);
    const page = params.get('page');
    const v = params.get('v');
    const report = {page, v, mapMs: message.mapMs, texts: message.texts, pictures: message.pictures, bars: message.bars};
    try {
        const capture = () => new Promise((resolve) => chrome.tabs.captureVisibleTab({format: 'png'}, resolve));
        const activate = (tabId) => new Promise((resolve) => chrome.tabs.update(tabId, {active: true}, resolve));
        // a browser policy can install an add-on that opens its own page on top:
        // with that showing there must be no screenshot
        const other = await new Promise((resolve) => chrome.tabs.create({url: 'about:blank', active: true}, resolve));
        report.refusedOtherTab = await redactedScreenshot(sender.tab.id).then(() => false, (error) => error.message === 'another tab is showing');
        chrome.tabs.remove(other.id);
        await activate(sender.tab.id);
        await new Promise((resolve) => setTimeout(resolve, 500));
        const raw = await capture();
        seed();
        const start = performance.now();
        const redacted = await dataURL(await redactedScreenshot(sender.tab.id));
        report.shotMs = Math.round(performance.now() - start);
        const now = {raw: await pixels(raw), redacted: await pixels(redacted)};
        report.size = `${now.raw.width}x${now.raw.height}`;
        if (v === 'b') {
            const tolerance = Number(params.get('tolerance'));
            const leak = differing(shots[page].redacted, now.redacted, tolerance);
            report.leaked = leak.count;
            report.leakedAt = leak.at;
            report.control = differing(shots[page].raw, now.raw, tolerance).count;
        }
        shots[page] = now;
        Object.assign(report, {raw, redacted});
    } catch (error) {
        report.error = String(error);
    }
    const {next} = await (await fetch(new URL('/', sender.tab.url), {method: 'POST', body: JSON.stringify(report)})).json();
    if (next) {
        chrome.tabs.update(sender.tab.id, {url: next});
    }
});
