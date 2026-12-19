import {DEFAULT_SETTINGS} from '../../../src/defaults';
import type {UserSettings} from '../../../src/definitions';
import {canReport, reportIssueURL, reportedAddress} from '../../../src/utils/report-issue';
import type {ReportedPage} from '../../../src/utils/report-issue';

const CONTEXT = {version: '1.2.3', debug: false, userAgent: 'TestBrowser/1.0'};

function makePage(over: Partial<ReportedPage> = {}): ReportedPage {
    return {url: 'https://broken.example/docs', isProtected: false, isInjected: true, isInDarkList: false, isDarkThemeDetected: null, ...over};
}

function makeSettings(over: Partial<UserSettings> = {}): UserSettings {
    return {...DEFAULT_SETTINGS, ...over};
}

function issue(settings = makeSettings(), page = makePage(), context = CONTEXT) {
    const link = new URL(reportIssueURL(settings, page, context)!);
    return {link, title: link.searchParams.get('title'), body: link.searchParams.get('body')!};
}

describe('the reported address keeps nothing private', () => {
    test('query, fragment and credentials are dropped', () => {
        expect(reportedAddress('https://user:secret@shop.example/cart?token=abc#step'))
            .toBe('https://shop.example/cart');
    });

    test('path parts that are not plain words are blanked', () => {
        expect(reportedAddress('https://chatgpt.example/c/6f3a9b12-77aa-4c1d')).toBe('https://chatgpt.example/c/…');
        expect(reportedAddress('https://docs.example/document/d/1AbCdEfGh/edit')).toBe('https://docs.example/document/d/…/edit');
        expect(reportedAddress('https://mail.example/reset/QwErTyUiOp')).toBe('https://mail.example/reset/…');
        expect(reportedAddress('https://a.example/abcdefghijklmnopqrstuvwxyz')).toBe('https://a.example/…');
    });

    test('plain words, file names and locales stay', () => {
        expect(reportedAddress('https://capcut.example/en-US/my-edit/index.html'))
            .toBe('https://capcut.example/en-US/my-edit/index.html');
    });

    test('a very long path is cut', () => {
        const url = `https://a.example${'/word'.repeat(100)}`;
        expect(reportedAddress(url)!.length).toBe('https://a.example'.length + 200);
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
        expect(body).toContain('- Page: https://broken.example/docs\n');
        expect(body).toContain('- Darkened: yes (site set to Auto)');
        expect(body).toContain('- Look: Dynamic, brightness 100, contrast 100, saturation 100, sepia 0');
        expect(body).toContain('- AI Enhance fix: no');
        expect(body).toContain('- Judged already dark: not checked');
        expect(body).toContain('- On the dark-sites list: no');
        expect(body).toContain('- Script running on the page: yes');
        expect(body).toContain('- MyEyes! 1.2.3\n');
        expect(body).toContain('- TestBrowser/1.0');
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
        expect(reportIssueURL(makeSettings(), makePage({url: 'about:addons'}), CONTEXT)).toBeNull();
        expect(reportIssueURL(makeSettings(), makePage({isProtected: true}), CONTEXT)).toBeNull();
        expect(canReport(makePage())).toBe(true);
    });
});
