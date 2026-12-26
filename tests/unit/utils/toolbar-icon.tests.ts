import {isDarkening, toolbarIconState} from '../../../src/utils/toolbar-icon';
import type {PageFacts} from '../../../src/utils/toolbar-icon';

/** A bright page on a site left on Auto, with MyEyes switched on. */
function facts(over: Partial<PageFacts> = {}): PageFacts {
    return {switchedOn: true, siteMode: 'auto', urlEnabled: true, siteEligible: true, detectedDark: false, inDarkList: false, ...over};
}

describe('isDarkening', () => {
    it('darkens a bright page on an Auto site', () => {
        expect(isDarkening(facts())).toBe(true);
    });

    it('leaves a detected-dark page alone', () => {
        expect(isDarkening(facts({detectedDark: true}))).toBe(false);
    });

    it('darkens a detected-dark page when the site is set to Enabled', () => {
        expect(isDarkening(facts({detectedDark: true, siteMode: 'enabled'}))).toBe(true);
    });

    it('does not darken when MyEyes is switched off, or the URL is not enabled', () => {
        expect(isDarkening(facts({switchedOn: false}))).toBe(false);
        expect(isDarkening(facts({urlEnabled: false}))).toBe(false);
    });
});

describe('toolbarIconState', () => {
    it('converting: darkening a bright page', () => {
        expect(toolbarIconState(facts())).toBe('converting');
    });

    it('converting: a dark page on an Enabled site is still darkened', () => {
        expect(toolbarIconState(facts({detectedDark: true, siteMode: 'enabled'}))).toBe('converting');
    });

    it('already_dark: detected dark on a site that is on', () => {
        expect(toolbarIconState(facts({detectedDark: true}))).toBe('already_dark');
    });

    it('already_dark: on the dark-sites list (isURLEnabled says no)', () => {
        expect(toolbarIconState(facts({inDarkList: true, urlEnabled: false}))).toBe('already_dark');
    });

    it('disabled_dark: a Disabled site whose page is known dark', () => {
        expect(toolbarIconState(facts({siteMode: 'disabled', urlEnabled: false, siteEligible: false, detectedDark: true}))).toBe('disabled_dark');
        expect(toolbarIconState(facts({siteMode: 'disabled', urlEnabled: false, siteEligible: false, inDarkList: true}))).toBe('disabled_dark');
    });

    it('disabled_dark: a dark page on a site MyEyes would not darken anyway (not eligible, e.g. "enabled by default" is off)', () => {
        expect(toolbarIconState(facts({urlEnabled: false, siteEligible: false, detectedDark: true}))).toBe('disabled_dark');
    });

    it('disabled_dark: MyEyes switched off, page known dark', () => {
        expect(toolbarIconState(facts({switchedOn: false, inDarkList: true, urlEnabled: false}))).toBe('disabled_dark');
    });

    it('disabled_bright: a Disabled site, page not known dark', () => {
        expect(toolbarIconState(facts({siteMode: 'disabled', urlEnabled: false, siteEligible: false}))).toBe('disabled_bright');
    });

    it('disabled_bright: MyEyes switched off', () => {
        expect(toolbarIconState(facts({switchedOn: false}))).toBe('disabled_bright');
    });

    it('disabled_bright: a page MyEyes cannot run on (protected, PDF off…)', () => {
        expect(toolbarIconState(facts({urlEnabled: false}))).toBe('disabled_bright');
    });
});
