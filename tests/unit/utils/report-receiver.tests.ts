import {readFileSync} from 'fs';
import {join} from 'path';

import {DEFAULT_SETTINGS} from '../../../src/defaults';
import {draftReport, reportPayload} from '../../../src/utils/report-issue';

// Apps Script code (tools/report-receiver), run here against stand-ins for Google's services
const SOURCE = readFileSync(join(__dirname, '../../../tools/report-receiver/Code.gs'), 'utf8');
const PNG = 'iVBORw0KGgoAAAANSUhEUg==';

function load() {
    const mails: any[] = [];
    const properties = new Map<string, string>();
    const services = {
        ContentService: {
            MimeType: {JSON: 'json'},
            createTextOutput: (text: string) => ({setMimeType: () => JSON.parse(text)}),
        },
        LockService: {getScriptLock: () => ({waitLock: () => {}, releaseLock: () => {}})},
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (key: string) => properties.get(key) || null,
                setProperty: (key: string, value: string) => properties.set(key, value),
            }),
        },
        Session: {getEffectiveUser: () => ({getEmail: () => 'owner@example.com'})},
        Utilities: {
            base64Decode: (data: string) => Buffer.from(data, 'base64'),
            newBlob: (bytes: Buffer, type: string, name: string) => ({bytes, type, name}),
        },
        MailApp: {sendEmail: (mail: any) => mails.push(mail)},
    };
    const doPost = new Function(...Object.keys(services), `${SOURCE}\nreturn doPost;`)(...Object.values(services));
    const post = (contents: string) => doPost({postData: {contents}});
    return {post, mails};
}

function report(over: object = {}) {
    return JSON.stringify({
        version: 1, site: 'https://broken.example/…', note: 'menu is white',
        details: ['Darkened: yes'], styles: 'Still light:\n  div.menu', screenshot: PNG, ...over,
    });
}

describe('the report receiver', () => {
    test('mails a report to its owner, screenshot attached', () => {
        const {post, mails} = load();
        expect(post(report())).toEqual({ok: true});
        expect(mails).toHaveLength(1);
        expect(mails[0].to).toBe('owner@example.com');
        expect(mails[0].subject).toBe('MyEyes! report: broken.example');
        expect(mails[0].body).toContain('menu is white');
        expect(mails[0].body).toContain('- Darkened: yes');
        expect(mails[0].body).toContain('div.menu');
        expect(mails[0].attachments[0].name).toBe('screenshot.png');
    });

    test('takes what the add-on sends', () => {
        const {post, mails} = load();
        const drafted = draftReport(
            DEFAULT_SETTINGS,
            {url: 'https://broken.example:8443/a', isProtected: false, isInjected: true, isInDarkList: false, isDarkThemeDetected: null},
            {version: '1.0.0', debug: false, userAgent: 'TestBrowser/1.0'},
        )!;
        const draft = {...drafted, screenshot: `data:image/png;base64,${PNG}`, styles: null};
        const payload = reportPayload(draft, {screenshot: true, styles: true, details: true}, '');
        expect(post(JSON.stringify(payload))).toEqual({ok: true});
        expect(mails[0].subject).toBe('MyEyes! report: broken.example:8443');
    });

    test('takes nothing but the report\'s shape', () => {
        const {post, mails} = load();
        const bad = [
            '', 'not json', '{}',
            report({version: 2}),
            report({site: 'https://broken.example/private/path'}),
            report({site: 'https://broken.example/\nBcc: x@y.example'}),
            report({note: 'x'.repeat(2001)}),
            report({details: ['x'.repeat(501)]}),
            report({details: 'text'}),
            report({styles: 7}),
            report({screenshot: 'R0lGODlh'}),
            report({screenshot: `${PNG}<script>`}),
        ];
        for (const contents of bad) {
            expect(post(contents).ok).toBe(false);
        }
        expect(mails).toHaveLength(0);
    });

    test('stops after twenty a day', () => {
        const {post, mails} = load();
        for (let i = 0; i < 20; i++) {
            expect(post(report()).ok).toBe(true);
        }
        expect(post(report())).toEqual({ok: false, error: 'too many reports today'});
        expect(mails).toHaveLength(20);
    });
});
