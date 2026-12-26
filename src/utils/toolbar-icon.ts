import type {SiteEnableMode} from './site-enable';

/**
 * MyEyes! toolbar icon: which of the four states a page gets. Pure logic, no
 * browser APIs (tests: tests/unit/utils/toolbar-icon.tests.ts). The artwork is
 * brand/toolbar-icons/, rendered to src/icons/me_<state>_<size>.png.
 *
 *   converting       MyEyes is darkening the page
 *   already_dark     MyEyes is on for the site; the page is dark, so it is left alone
 *   disabled_dark    MyEyes is off for the site (or switched off); the page is known dark
 *   disabled_bright  MyEyes is off for the site (or switched off, or can't run
 *                    there); the page is not known to be dark
 *
 * "Known dark" is what MyEyes has seen: the dark-sites list, or the detector
 * having run on the page. A page MyEyes never ran on (a Disabled site, a
 * protected page) is dark-unknown, so it gets disabled_bright.
 *
 * Tabs MyEyes has said nothing about (a new tab, a protected page) show
 * already_dark, the calm "on" icon: it is also the manifest's default icon
 * (IconManager.DEFAULT_STATE), and only a tab MyEyes ran on gets a state of its own.
 */
export type ToolbarIconState = 'converting' | 'already_dark' | 'disabled_dark' | 'disabled_bright';

export interface PageFacts {
    /** the extension itself is switched on (not paused by its toggle or automation) */
    switchedOn: boolean;
    siteMode: SiteEnableMode;
    /** isURLEnabled for the page: false for Disabled sites, protected pages, dark-sites list… */
    urlEnabled: boolean;
    /**
     * isURLEnabled with the dark-sites list set aside: would MyEyes darken this
     * URL if the page were light? False for a Disabled site, a protected page, a
     * PDF with PDFs off, and every site when "enabled by default" is off.
     */
    siteEligible: boolean;
    /** the dark-theme detector found the page already dark */
    detectedDark: boolean;
    /** the page is on the dark-sites list */
    inDarkList: boolean;
}

/**
 * Is MyEyes applying a theme to the page? The one place this is decided:
 * Extension.getTabMessage builds the page's message from it, and the icon
 * follows from the same answer. A detected-dark page is left alone unless the
 * site is set to Enabled ("darken even if already dark").
 */
export function isDarkening(facts: PageFacts): boolean {
    const leaveDark = facts.detectedDark && facts.siteMode !== 'enabled';
    return facts.switchedOn && facts.urlEnabled && !leaveDark;
}

export function toolbarIconState(facts: PageFacts): ToolbarIconState {
    if (isDarkening(facts)) {
        return 'converting';
    }
    if (facts.detectedDark || facts.inDarkList) {
        // on for the site only if MyEyes would have darkened it were it light
        return facts.switchedOn && facts.siteEligible ? 'already_dark' : 'disabled_dark';
    }
    return 'disabled_bright';
}
