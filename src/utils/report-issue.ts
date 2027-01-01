/**
 * MyEyes!: what a broken-page report says. Pure, so what leaves the browser is
 * unit-tested. The popup's report button drafts it, the report page (ui/report)
 * shows it, and nothing leaves until the user presses Send there, or opens the
 * public GitHub issue instead (adr/0013). Only what triage needs goes in
 * (PRIVACY.md lists it), and only what Firefox's data consent allows (adr/0010).
 */
import type {TabInfo, UserSettings} from '../definitions';
import {ThemeEngine} from '../generators/theme-engines';

import {REPO_URL} from './links';
import {engineName, resolveSiteTheme, siteMode} from './named-themes';
import {SITE_ENABLE_LABELS, getSiteEnableMode} from './site-enable';
import {getURLHostOrProtocol, isURLEnabled, isURLInList} from './url';

export type ReportedPage = Pick<TabInfo, 'url' | 'isProtected' | 'isInjected' | 'isInDarkList' | 'isDarkThemeDetected'>;

export interface ReportContext {
    version: string;
    debug: boolean;
    userAgent: string;
}

export interface Report {
    /** The site only, see reportedAddress. */
    address: string;
    host: string;
    /** How MyEyes! treats the page, and what it runs on. */
    details: string[];
}

/** What the popup hands to the report page. */
export interface ReportDraft extends Report {
    /** A `data:image/png` URL of the redacted screenshot. */
    screenshot: string | null;
    styles: string | null;
}

/** What the user left ticked on the report page. */
export interface ReportChoice {
    screenshot: boolean;
    styles: boolean;
    details: boolean;
}

/** What the receiver (tools/report-receiver) takes. */
export interface ReportPayload {
    version: 1;
    site: string;
    note: string;
    details: string[];
    styles: string | null;
    /** PNG, base64. */
    screenshot: string | null;
}

export const REPORT_DRAFT_KEY = 'reportDraft';
export const NOTE_MAX_LENGTH = 2000;
/** GitHub refuses a longer new-issue link. */
const MAX_LINK_LENGTH = 7500;

/** Firefox's data types (manifest `data_collection_permissions.optional`): the address, the settings... */
export const REPORT_DATA = ['browsingActivity', 'technicalAndInteraction'];
/** ...and what is taken from the page: the screenshot and the style list. */
export const PAGE_DATA = 'websiteContent';

/** `address`: which site it is. `details`: the settings, version and browser. `page`: taken from the page. */
export interface ReportConsent {
    address: boolean;
    details: boolean;
    page: boolean;
}

export function consentFrom(granted: string[] = []): ReportConsent {
    return {
        address: granted.includes('browsingActivity'),
        details: granted.includes('technicalAndInteraction'),
        page: granted.includes(PAGE_DATA),
    };
}

/** The data types behind what is ticked. The site's address always goes. */
export function dataToSend(choice: ReportChoice): string[] {
    return [
        'browsingActivity',
        ...(choice.details ? ['technicalAndInteraction'] : []),
        ...(choice.screenshot || choice.styles ? [PAGE_DATA] : []),
    ];
}

/**
 * The page's address as reported, null when it is not a web page. The site only:
 * a path can name a person, a document or a secret, and nothing tells those from
 * harmless words ("/jane.doe").
 */
export function reportedAddress(url: string): string | null {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch (err) {
        return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
    }
    return parsed.origin + (parsed.pathname === '/' ? '/' : '/…');
}

/** Not for the browser's own pages, nor the sites it keeps extensions out of. */
export function canReport(page: ReportedPage): boolean {
    return !page.isProtected && reportedAddress(page.url) !== null;
}

function yesNo(value: boolean | null): string {
    if (value === null) {
        return 'not checked';
    }
    return value ? 'yes' : 'no';
}

/** How MyEyes! treats the page, what it found there, and what it runs on. */
function detailLines(settings: UserSettings, page: ReportedPage, context: ReportContext): string[] {
    const {url} = page;
    const mode = siteMode(settings, url);
    // engineName files the legacy SVG filter under Filter+, as the cards do; triage needs to tell them apart
    const engine = mode.engine === ThemeEngine.svgFilter ? 'SVG filter' : engineName(mode.engine);
    const look = {engine, custom: `Custom on ${engine}`, theme: `saved theme on ${engine}`}[mode.card];
    const {brightness, contrast, grayscale, sepia} = resolveSiteTheme(settings, url).theme;
    const enable = SITE_ENABLE_LABELS[getSiteEnableMode(settings, url)];
    const darkened = settings.enabled && isURLEnabled(url, settings, page);
    const enhanced = (settings.siteFixes || []).some((fix) => isURLInList(url, fix.url));
    return [
        `Darkened: ${yesNo(darkened)} (site set to ${enable}${settings.enabled ? '' : ', MyEyes! is off'})`,
        `Look: ${look}, brightness ${brightness}, contrast ${contrast}, saturation ${100 - grayscale}, sepia ${sepia}`,
        `AI Enhance fix: ${yesNo(enhanced)}`,
        `Judged already dark: ${yesNo(page.isDarkThemeDetected)}`,
        `On the dark-sites list: ${yesNo(page.isInDarkList)}`,
        `Script running on the page: ${yesNo(page.isInjected)}`,
        `MyEyes! ${context.version}${context.debug ? ' (dev build)' : ''}`,
        context.userAgent,
    ];
}

/** null when there is nothing to report. */
export function draftReport(settings: UserSettings, page: ReportedPage, context: ReportContext): Report | null {
    if (!canReport(page)) {
        return null;
    }
    return {
        address: reportedAddress(page.url)!,
        host: getURLHostOrProtocol(page.url),
        details: detailLines(settings, page, context),
    };
}

/** What Send posts: the ticked parts of the draft, and the user's own words. */
export function reportPayload(draft: ReportDraft, choice: ReportChoice, note: string): ReportPayload {
    return {
        version: 1,
        site: draft.address,
        note: note.trim().slice(0, NOTE_MAX_LENGTH),
        details: choice.details ? draft.details : [],
        styles: choice.styles ? draft.styles : null,
        screenshot: choice.screenshot && draft.screenshot ? draft.screenshot.replace(/^data:image\/png;base64,/, '') : null,
    };
}

export interface IssueContent {
    consent: ReportConsent;
    note?: string;
    styles?: string | null;
    /** The redacted screenshot is on the clipboard: a link carries no picture (adr/0012). */
    copied?: boolean;
}

/** The new-issue link. Opening it already hands its text to GitHub. */
export function reportIssueURL(report: Report, {consent, note = '', styles = null, copied = false}: IssueContent): string {
    const title = consent.address ? `Broken page: ${report.host}` : 'Broken page';
    function link(words: string, list: string | null) {
        const body = [
            '**What looks wrong?**',
            '',
            words,
            '',
            ...(copied ? [
                '**Screenshot:** paste it here (⌘V or Ctrl+V). It is on your clipboard, with the text made up and the pictures blurred: look at it before you submit.',
                '',
            ] : ['(a screenshot helps: paste it here)', '']),
            '---',
            `- Page: ${consent.address ? report.address : '(paste its address here)'}`,
            ...(consent.details ? report.details.map((line) => `- ${line}`) : []),
            // class names can give the site away
            ...(list && consent.address && consent.page ? ['', '**Still light or hard to read** (found by MyEyes!)', '```', list, '```'] : []),
        ].join('\n');
        // no labels: GitHub answers 404 to people who may not set them
        return `${REPO_URL}/issues/new?${new URLSearchParams({title, body})}`;
    }

    let words = note.trim().slice(0, NOTE_MAX_LENGTH);
    let url = link(words, styles);
    if (url.length > MAX_LINK_LENGTH) {
        url = link(words, null);
    }
    while (url.length > MAX_LINK_LENGTH && words) {
        words = words.slice(0, Math.floor(words.length * 0.8));
        url = link(words, null);
    }
    return url;
}
