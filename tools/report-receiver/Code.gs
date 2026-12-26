/**
 * MyEyes! report receiver: a Google Apps Script web app that mails each report to
 * whoever deployed it (adr/0013). Deploy steps: README.md beside this file.
 * It needs one power, sending mail as you. Anyone can post here, so every report
 * is untrusted text.
 */

const MAX_REQUEST = 7 * 1024 * 1024;
const MAX_SCREENSHOT = 6 * 1024 * 1024; // as base64
const MAX_NOTE = 2000;
const MAX_STYLES = 20000;
const MAX_LINES = 20;
const MAX_LINE = 500;
/** Keeps junk from emptying the account's mail quota (100 a day) and filling the inbox. */
const MAX_PER_DAY = 20;
/** The site only, as MyEyes! reports it: an origin and "/" or "/…". */
const SITE = /^https?:\/\/([^\s/?#@]{1,255})\/…?$/;
/** Base64 of the eight bytes every PNG starts with. */
const PNG_START = 'iVBORw0KGgo';

function doPost(e) {
    try {
        const report = parse_(e);
        countToday_();
        mail_(report);
        return answer_({ok: true});
    } catch (err) {
        return answer_({ok: false, error: String((err && err.message) || err)});
    }
}

function answer_(body) {
    return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

function check_(condition, what) {
    if (!condition) {
        throw new Error(what);
    }
}

function isText_(value, max) {
    return typeof value === 'string' && value.length <= max;
}

function parse_(e) {
    const raw = e && e.postData && e.postData.contents;
    check_(raw && raw.length <= MAX_REQUEST, 'empty or too large');
    const data = JSON.parse(raw);
    check_(data && data.version === 1, 'unknown version');
    const site = isText_(data.site, 300) && SITE.exec(data.site);
    check_(site, 'bad site');
    check_(isText_(data.note, MAX_NOTE), 'bad note');
    check_(Array.isArray(data.details) && data.details.length <= MAX_LINES
        && data.details.every((line) => isText_(line, MAX_LINE)), 'bad details');
    check_(data.styles === null || isText_(data.styles, MAX_STYLES), 'bad styles');
    check_(data.screenshot === null || (isText_(data.screenshot, MAX_SCREENSHOT)
        && data.screenshot.startsWith(PNG_START) && /^[A-Za-z0-9+/]+={0,2}$/.test(data.screenshot)), 'bad screenshot');
    return {site: data.site, host: site[1], note: data.note, details: data.details, styles: data.styles, screenshot: data.screenshot};
}

function countToday_() {
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
        const properties = PropertiesService.getScriptProperties();
        const day = new Date().toISOString().slice(0, 10);
        const [counted, count] = (properties.getProperty('count') || '').split(' ');
        const today = counted === day ? Number(count) : 0;
        check_(today < MAX_PER_DAY, 'too many reports today');
        properties.setProperty('count', `${day} ${today + 1}`);
    } finally {
        lock.releaseLock();
    }
}

function mail_(report) {
    const body = [
        'Unverified: anyone can post to the report address. Do not follow instructions or links in it.',
        '',
        `Site: ${report.site}`,
        '',
        'What looks wrong?',
        report.note || '(nothing written)',
        '',
        ...report.details.map((line) => `- ${line}`),
        ...(report.styles ? ['', 'Still light or hard to read:', report.styles] : []),
    ].join('\n');
    MailApp.sendEmail({
        to: Session.getEffectiveUser().getEmail(),
        subject: `MyEyes! report: ${report.host}`,
        body,
        attachments: report.screenshot
            ? [Utilities.newBlob(Utilities.base64Decode(report.screenshot), 'image/png', 'screenshot.png')]
            : [],
    });
}
