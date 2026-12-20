/**
 * MyEyes!: the prefilled GitHub issue behind the popup's "Report this page" button.
 * Pure, so what leaves the browser is unit-tested. Opening the link already hands its
 * text to GitHub, so only what triage needs goes in (PRIVACY.md lists it), and only
 * what Firefox's data consent allows (adr/0010). Nothing is published until the user
 * presses GitHub's own button. A link carries no picture: the redacted screenshot
 * goes to the clipboard, and the user pastes it (adr/0012).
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

/** Firefox's data types for this (manifest `data_collection_permissions.optional`). */
export const REPORT_DATA = ['browsingActivity', 'technicalAndInteraction'];

/** `address`: which site it is. `details`: the settings, version and browser. */
export interface ReportConsent {
    address: boolean;
    details: boolean;
}

export function consentFrom(granted: string[] = []): ReportConsent {
    return {address: granted.includes('browsingActivity'), details: granted.includes('technicalAndInteraction')};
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
    const engine = engineName(mode.engine);
    const look = {engine, custom: `Custom on ${engine}`, theme: `saved theme on ${engine}`}[mode.card];
    const {brightness, contrast, grayscale, sepia} = resolveSiteTheme(settings, url).theme;
    const enable = SITE_ENABLE_LABELS[getSiteEnableMode(settings, url)];
    const darkened = settings.enabled && isURLEnabled(url, settings, page);
    const enhanced = (settings.siteFixes || []).some((fix) => isURLInList(url, fix.url));
    return [
        `- Darkened: ${yesNo(darkened)} (site set to ${enable}${settings.enabled ? '' : ', MyEyes! is off'})`,
        `- Look: ${look}, brightness ${brightness}, contrast ${contrast}, saturation ${100 - grayscale}, sepia ${sepia}`,
        `- AI Enhance fix: ${yesNo(enhanced)}`,
        `- Judged already dark: ${yesNo(page.isDarkThemeDetected)}`,
        `- On the dark-sites list: ${yesNo(page.isInDarkList)}`,
        `- Script running on the page: ${yesNo(page.isInjected)}`,
        `- MyEyes! ${context.version}${context.debug ? ' (dev build)' : ''}`,
        `- ${context.userAgent}`,
    ];
}

const ASK_FOR_SCREENSHOT = [
    '**What looks wrong?** (a screenshot helps: paste it here)',
    '',
    '',
];

const PASTE_SCREENSHOT = [
    '**What looks wrong?**',
    '',
    '',
    '**Screenshot:** paste it here (⌘V or Ctrl+V). It is on your clipboard, with the text made up and the pictures blurred: look at it before you submit.',
    '',
    '',
];

/**
 * The new-issue link for this page, null when there is nothing to report.
 * `copied`: the redacted screenshot is on the clipboard.
 */
export function reportIssueURL(settings: UserSettings, page: ReportedPage, context: ReportContext, consent: ReportConsent, copied = false): string | null {
    if (!canReport(page)) {
        return null;
    }
    const body = [
        ...(copied ? PASTE_SCREENSHOT : ASK_FOR_SCREENSHOT),
        '---',
        `- Page: ${consent.address ? reportedAddress(page.url) : '(paste its address here)'}`,
        ...(consent.details ? detailLines(settings, page, context) : []),
    ].join('\n');
    const title = consent.address ? `Broken page: ${getURLHostOrProtocol(page.url)}` : 'Broken page';
    // no labels: GitHub answers 404 to people who may not set them
    return `${REPO_URL}/issues/new?${new URLSearchParams({title, body})}`;
}
