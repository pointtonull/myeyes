import {readFileSync} from 'fs';
import {join} from 'path';

import {DEFAULT_SETTINGS} from '../../../src/defaults';
import type {UserSettings} from '../../../src/definitions';
import {ThemeEngine} from '../../../src/generators/theme-engines';
import {PAGE_DATA, REPORT_DATA, canReport, consentFrom, dataToSend, draftReport, reportIssueURL, reportPayload, reportedAddress} from '../../../src/utils/report-issue';
import type {IssueContent, ReportDraft, ReportedPage} from '../../../src/utils/report-issue';

const CONTEXT = {version: '1.2.3', debug: false, userAgent: 'TestBrowser/1.0'};
const ALL = {address: true, details: true, page: true};
const NOTHING_TICKED = {screenshot: false, styles: false, details: false};

function makePage(over: Partial<ReportedPage> = {}): ReportedPage {
    return {url: 'https://broken.example/docs', isProtected: false, isInjected: true, isInDarkList: false, isDarkThemeDetected: null, ...over};
}

function makeSettings(over: Partial<UserSettings> = {}): UserSettings {
    return {...DEFAULT_SETTINGS, ...over};
}

function makeDraft(settings = makeSettings(), page = makePage(), context = CONTEXT): ReportDraft {
    return {...draftReport(settings, page, context)!, screenshot: 'data:image/png;base64,iVBORw0KGgo=', styles: 'Still light:\n  div.menu'};
}

function issue(content: Partial<IssueContent> = {}, draft = makeDraft()) {
    const link = new URL(reportIssueURL(draft, {consent: ALL, ...content}));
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

describe('the draft', () => {
    test('carries what triage needs', () => {
        const {address, host, details} = makeDraft();
        expect(address).toBe('https://broken.example/…');
        expect(host).toBe('broken.example');
        expect(details).toEqual([
            'Darkened: yes (site set to Auto)',
            'Look: Dynamic, brightness 100, contrast 100, saturation 100, sepia 0',
            'AI Enhance fix: no',
            'Judged already dark: not checked',
            'On the dark-sites list: no',
            'Script running on the page: yes',
            'MyEyes! 1.2.3',
            'TestBrowser/1.0',
        ]);
    });

    test('says how the site is set up', () => {
        const settings = makeSettings({
            disabledFor: ['broken.example'],
            siteFixes: [{url: ['broken.example'], css: 'a {}', target: 'a', source: 'generated', created: 0}],
        });
        const {details} = makeDraft(settings, makePage({isDarkThemeDetected: true}));
        expect(details).toContain('Darkened: no (site set to Disabled)');
        expect(details).toContain('AI Enhance fix: yes');
        expect(details).toContain('Judged already dark: yes');
    });

    test('the Look line tells the SVG filter from Filter+', () => {
        const look = (engine: ThemeEngine) => makeDraft(makeSettings({theme: {...DEFAULT_SETTINGS.theme, engine}})).details[1];
        expect(look(ThemeEngine.cssFilter)).toMatch(/^Look: Filter\+, /);
        expect(look(ThemeEngine.svgFilter)).toMatch(/^Look: SVG filter, /);
        expect(look(ThemeEngine.dynamicTheme)).toMatch(/^Look: Dynamic, /);
    });

    test('a site with its own tweaks names the SVG filter too', () => {
        const settings = makeSettings({
            customThemes: [{
                url: ['broken.example'],
                theme: {...DEFAULT_SETTINGS.theme, engine: ThemeEngine.svgFilter, brightness: 80},
            }],
        });
        expect(makeDraft(settings).details[1]).toBe('Look: Custom on SVG filter, brightness 80, contrast 100, saturation 100, sepia 0');
    });

    test('marks the extension being off and a dev build', () => {
        const {details} = makeDraft(makeSettings({enabled: false}), makePage(), {...CONTEXT, debug: true});
        expect(details).toContain('Darkened: no (site set to Auto, MyEyes! is off)');
        expect(details).toContain('MyEyes! 1.2.3 (dev build)');
    });

    test('there is none for browser pages or protected sites', () => {
        expect(draftReport(makeSettings(), makePage({url: 'about:addons'}), CONTEXT)).toBeNull();
        expect(draftReport(makeSettings(), makePage({isProtected: true}), CONTEXT)).toBeNull();
        expect(canReport(makePage())).toBe(true);
    });
});

describe('what Send posts', () => {
    test('everything ticked, the picture as bare base64', () => {
        const draft = makeDraft();
        expect(reportPayload(draft, {screenshot: true, styles: true, details: true}, '  menu is white \n')).toEqual({
            version: 1,
            site: 'https://broken.example/…',
            note: 'menu is white',
            details: draft.details,
            styles: draft.styles,
            screenshot: 'iVBORw0KGgo=',
        });
    });

    test('nothing unticked goes', () => {
        const payload = reportPayload(makeDraft(), NOTHING_TICKED, '');
        expect(payload).toEqual({version: 1, site: 'https://broken.example/…', note: '', details: [], styles: null, screenshot: null});
    });

    test('a long note is cut', () => {
        expect(reportPayload(makeDraft(), NOTHING_TICKED, 'x'.repeat(5000)).note).toHaveLength(2000);
    });
});

describe('the GitHub link', () => {
    test('opens a new issue on the MyEyes! repository, with no labels', () => {
        const {link, title} = issue();
        expect(link.origin + link.pathname).toBe('https://github.com/pointtonull/myeyes/issues/new');
        expect([...link.searchParams.keys()]).toEqual(['title', 'body']);
        expect(title).toBe('Broken page: broken.example');
    });

    test('carries the draft and the note', () => {
        const {body} = issue({note: 'menu is white', styles: 'Still light:\n  div.menu'});
        expect(body).toContain('**What looks wrong?**\n\nmenu is white\n');
        expect(body).toContain('- Page: https://broken.example/…\n');
        expect(body).toContain('- Darkened: yes (site set to Auto)');
        expect(body).toContain('- TestBrowser/1.0');
        expect(body).toContain('```\nStill light:\n  div.menu\n```');
    });

    test('asks to paste the screenshot only when one is on the clipboard', () => {
        const without = issue().body;
        expect(without).toContain('(a screenshot helps: paste it here)');
        expect(without).not.toContain('clipboard');
        expect(issue({copied: true}).body).toContain('**Screenshot:** paste it here (⌘V or Ctrl+V). It is on your clipboard');
    });

    test('the query string never reaches the link', () => {
        const draft = makeDraft(makeSettings(), makePage({url: 'https://broken.example/docs?session=topsecret'}));
        expect(issue({}, draft).link.href).not.toContain('topsecret');
    });

    test('stays short enough for GitHub: the list goes first, then the end of the note', () => {
        const long = issue({note: 'menu', styles: 'x'.repeat(9000)});
        expect(long.link.href.length).toBeLessThanOrEqual(7500);
        expect(long.body).toContain('menu');
        expect(long.body).not.toContain('xxx');
        expect(issue({note: 'é'.repeat(2000)}).link.href.length).toBeLessThanOrEqual(7500);
    });
});

describe('only what Firefox\'s data consent allows is sent', () => {
    const report = (granted: string[]) => issue({consent: consentFrom(granted), styles: 'div.shop-menu'});

    test('nothing granted: an empty form', () => {
        const {title, body} = report([]);
        expect(title).toBe('Broken page');
        expect(body).toContain('- Page: (paste its address here)');
        expect(body).not.toMatch(/broken\.example|Darkened|MyEyes! 1|TestBrowser|shop-menu/);
    });

    test('browsing activity alone: the site, no settings, browser or class names', () => {
        const {title, body} = report(['browsingActivity']);
        expect(title).toBe('Broken page: broken.example');
        expect(body).toContain('- Page: https://broken.example/…');
        expect(body).not.toMatch(/Darkened|TestBrowser|shop-menu/);
    });

    test('technical data alone: the settings, not the site', () => {
        const {title, body} = report(['technicalAndInteraction']);
        expect(title).toBe('Broken page');
        expect(body).toContain('- Darkened: yes');
        expect(body).not.toContain('broken.example');
    });

    test('class names need the site to be allowed as well', () => {
        expect(report([PAGE_DATA]).body).not.toContain('shop-menu');
        expect(report(['browsingActivity', PAGE_DATA]).body).toContain('shop-menu');
    });

    test('asks for no more than what is ticked', () => {
        expect(dataToSend(NOTHING_TICKED)).toEqual(['browsingActivity']);
        expect(dataToSend({...NOTHING_TICKED, details: true})).toEqual(['browsingActivity', 'technicalAndInteraction']);
        expect(dataToSend({...NOTHING_TICKED, styles: true})).toEqual(['browsingActivity', PAGE_DATA]);
        expect(dataToSend({screenshot: true, styles: true, details: true})).toEqual([...REPORT_DATA, PAGE_DATA]);
    });

    test('the Firefox manifest declares all three as optional, and nothing as required', () => {
        const path = join(__dirname, '../../../src/manifest-firefox.json');
        const manifest = JSON.parse(readFileSync(path, 'utf8'));
        expect(manifest.browser_specific_settings.gecko.data_collection_permissions)
            .toEqual({required: ['none'], optional: [...REPORT_DATA, PAGE_DATA]});
    });
});
