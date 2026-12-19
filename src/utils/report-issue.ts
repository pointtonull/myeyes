/**
 * MyEyes!: the prefilled GitHub issue behind the popup's "Report this page" button.
 * Pure, so what leaves the browser is unit-tested. Opening the link already hands its
 * text to GitHub, so only what triage needs goes in (PRIVACY.md lists it). Nothing is
 * published until the user presses GitHub's own button.
 */
import type {TabInfo, UserSettings} from '../definitions';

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

// Only plain lowercase words ("my-edit", "index.html") and locales ("en-US") stay in
// the path: anything else may be an ID, a token or somebody's name.
const PLAIN_SEGMENT = /^([a-z]+([-_.][a-z]+)*|[a-z]{2}-[A-Z]{2})$/;
const MAX_SEGMENT = 24;
const MAX_PATH = 200;

/** The page's address as reported (no credentials, query or fragment), null when it is not a web page. */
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
    const path = parsed.pathname
        .split('/')
        .map((part) => !part || (part.length <= MAX_SEGMENT && PLAIN_SEGMENT.test(part)) ? part : '…')
        .join('/');
    return parsed.origin + path.slice(0, MAX_PATH);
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

/** The new-issue link for this page, null when there is nothing to report. */
export function reportIssueURL(settings: UserSettings, page: ReportedPage, context: ReportContext): string | null {
    if (!canReport(page)) {
        return null;
    }
    const {url} = page;
    const mode = siteMode(settings, url);
    const engine = engineName(mode.engine);
    const look = {engine, custom: `Custom on ${engine}`, theme: `saved theme on ${engine}`}[mode.card];
    const {brightness, contrast, grayscale, sepia} = resolveSiteTheme(settings, url).theme;
    const enable = SITE_ENABLE_LABELS[getSiteEnableMode(settings, url)];
    const darkened = settings.enabled && isURLEnabled(url, settings, page);
    const enhanced = (settings.siteFixes || []).some((fix) => isURLInList(url, fix.url));
    const body = [
        '**What looks wrong?** (a screenshot helps: paste it here)',
        '',
        '',
        '---',
        `- Page: ${reportedAddress(url)}`,
        `- Darkened: ${yesNo(darkened)} (site set to ${enable}${settings.enabled ? '' : ', MyEyes! is off'})`,
        `- Look: ${look}, brightness ${brightness}, contrast ${contrast}, saturation ${100 - grayscale}, sepia ${sepia}`,
        `- AI Enhance fix: ${yesNo(enhanced)}`,
        `- Judged already dark: ${yesNo(page.isDarkThemeDetected)}`,
        `- On the dark-sites list: ${yesNo(page.isInDarkList)}`,
        `- Script running on the page: ${yesNo(page.isInjected)}`,
        `- MyEyes! ${context.version}${context.debug ? ' (dev build)' : ''}`,
        `- ${context.userAgent}`,
    ].join('\n');
    const query = new URLSearchParams({title: `Broken page: ${getURLHostOrProtocol(url)}`, body});
    // no labels: GitHub answers 404 to people who may not set them
    return `${REPO_URL}/issues/new?${query}`;
}
