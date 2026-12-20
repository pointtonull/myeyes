import {readFileSync} from 'fs';
import {join} from 'path';

import {DEFAULT_SETTINGS} from '../../../src/defaults';
import type {UserSettings} from '../../../src/definitions';
import {REPORT_DATA, canReport, consentFrom, reportIssueURL, reportedAddress} from '../../../src/utils/report-issue';
import type {ReportedPage} from '../../../src/utils/report-issue';

const CONTEXT = {version: '1.2.3', debug: false, userAgent: 'TestBrowser/1.0'};
const ALL = {address: true, details: true};

function makePage(over: Partial<ReportedPage> = {}): ReportedPage {
    return {url: 'https://broken.example/docs', isProtected: false, isInjected: true, isInDarkList: false, isDarkThemeDetected: null, ...over};
}

function makeSettings(over: Partial<UserSettings> = {}): UserSettings {
    return {...DEFAULT_SETTINGS, ...over};
}

function issue(settings = makeSettings(), page = makePage(), context = CONTEXT, consent = ALL) {
    const link = new URL(reportIssueURL(settings, page, context, consent)!);
    return {link, title: link.searchParams.get('title'), body: link.searchParams.get('body')!};
}

describe('the reported address is the site only', () => {
    test('query, fragment and credentials are dropped', () => {
        expect(reportedAddress('https://user:secret@shop.example/?token=abc#step'))
            .toBe('https://shop.example/');
    });

    test('the path is blanked, names that look like plain words included', () => {
        for (const path of ['/jane.doe', '/in/john-smith', '/c/6f3a9b12-77aa-4c1d', '/reset/QwErTyUiOp']) {
            expect(reportedAddress(`https://social.example${path}`)).toBe('https://social.example/…');
        }
    });

    test('only web pages have one', () => {
        for (const url of ['about:blank', 'file:///Users/me/private.html', 'moz-extension://abc/page.html', 'chrome://settings', '']) {
            expect(reportedAddress(url)).toBeNull();
        }
    });
});

describe('the report link', () => {
    test('opens a new issue on the MyEyes! repository, with no labels', () => {
        const {link, title} = issue();
        expect(link.origin + link.pathname).toBe('https://github.com/pointtonull/myeyes/issues/new');
        expect([...link.searchParams.keys()]).toEqual(['title', 'body']);
        expect(title).toBe('Broken page: broken.example');
    });

    test('carries what triage needs', () => {
        const {body} = issue();
        expect(body).toContain('- Page: https://broken.example/…\n');
        expect(body).toContain('- Darkened: yes (site set to Auto)');
        expect(body).toContain('- Look: Dynamic, brightness 100, contrast 100, saturation 100, sepia 0');
        expect(body).toContain('- AI Enhance fix: no');
        expect(body).toContain('- Judged already dark: not checked');
        expect(body).toContain('- On the dark-sites list: no');
        expect(body).toContain('- Script running on the page: yes');
        expect(body).toContain('- MyEyes! 1.2.3\n');
        expect(body).toContain('- TestBrowser/1.0');
    });

    test('asks to paste the screenshot only when one is on the clipboard', () => {
        const without = issue().body;
        expect(without).toContain('(a screenshot helps: paste it here)');
        expect(without).not.toContain('clipboard');
        const link = reportIssueURL(makeSettings(), makePage(), CONTEXT, ALL, true)!;
        const body = new URL(link).searchParams.get('body')!;
        expect(body).toContain('**Screenshot:** paste it here (⌘V or Ctrl+V). It is on your clipboard');
        expect(body).toContain('- Page: https://broken.example/…\n');
    });

    test('the query string never reaches the link', () => {
        const {link} = issue(makeSettings(), makePage({url: 'https://broken.example/docs?session=topsecret'}));
        expect(link.href).not.toContain('topsecret');
    });

    test('says how the site is set up', () => {
        const settings = makeSettings({
            disabledFor: ['broken.example'],
            siteFixes: [{url: ['broken.example'], css: 'a {}', target: 'a', source: 'generated', created: 0}],
        });
        const {body} = issue(settings, makePage({isDarkThemeDetected: true}));
        expect(body).toContain('- Darkened: no (site set to Disabled)');
        expect(body).toContain('- AI Enhance fix: yes');
        expect(body).toContain('- Judged already dark: yes');
    });

    test('marks the extension being off and a dev build', () => {
        const {body} = issue(makeSettings({enabled: false}), makePage(), {...CONTEXT, debug: true});
        expect(body).toContain('- Darkened: no (site set to Auto, MyEyes! is off)');
        expect(body).toContain('- MyEyes! 1.2.3 (dev build)');
    });

    test('there is none for browser pages or protected sites', () => {
        expect(reportIssueURL(makeSettings(), makePage({url: 'about:addons'}), CONTEXT, ALL)).toBeNull();
        expect(reportIssueURL(makeSettings(), makePage({isProtected: true}), CONTEXT, ALL)).toBeNull();
        expect(canReport(makePage())).toBe(true);
    });
});

describe('only what Firefox\'s data consent allows is sent', () => {
    const report = (granted: string[]) => issue(makeSettings(), makePage(), CONTEXT, consentFrom(granted));

    test('nothing granted: an empty form', () => {
        const {title, body} = report([]);
        expect(title).toBe('Broken page');
        expect(body).toContain('- Page: (paste its address here)');
        expect(body).not.toMatch(/broken\.example|Darkened|MyEyes! 1|TestBrowser/);
    });

    test('browsing activity alone: the site, no settings or browser', () => {
        const {title, body} = report(['browsingActivity']);
        expect(title).toBe('Broken page: broken.example');
        expect(body).toContain('- Page: https://broken.example/…');
        expect(body).not.toMatch(/Darkened|TestBrowser/);
    });

    test('technical data alone: the settings, not the site', () => {
        const {title, body} = report(['technicalAndInteraction']);
        expect(title).toBe('Broken page');
        expect(body).toContain('- Darkened: yes');
        expect(body).not.toContain('broken.example');
    });

    test('the Firefox manifest declares both as optional, and nothing as required', () => {
        const path = join(__dirname, '../../../src/manifest-firefox.json');
        const manifest = JSON.parse(readFileSync(path, 'utf8'));
        expect(manifest.browser_specific_settings.gecko.data_collection_permissions)
            .toEqual({required: ['none'], optional: REPORT_DATA});
    });
});
