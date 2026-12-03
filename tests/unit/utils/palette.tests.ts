import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {DEFAULT_THEME} from '../../../src/defaults';
import {getPaletteChange} from '../../../src/ui/popup/theme/palette';
import {parseColorSchemeConfig} from '../../../src/utils/colorscheme-parser';
import {DEFAULT_THEME_ID, editSiteTheme, resolveSiteTheme} from '../../../src/utils/named-themes';
import type {ThemeSettings} from '../../../src/utils/named-themes';

const URL = 'https://example.com/';
const {result: schemes, error} = parseColorSchemeConfig(
    readFileSync(resolve(__dirname, '../../../src/config/color-schemes.drconf'), 'utf8'),
);

function makeSettings(): ThemeSettings {
    return {theme: {...DEFAULT_THEME}, presets: [], customThemes: [], defaultThemeId: DEFAULT_THEME_ID};
}

describe('getPaletteChange', () => {
    it('reads the shipped palettes', () => {
        expect(error).toBeNull();
        expect(Object.keys(schemes.dark)).toContain('Catppuccin');
    });

    it('sets the background, the text colour and the name in one change (dark)', () => {
        expect(getPaletteChange(true, 'Catppuccin', schemes)).toEqual({
            darkColorScheme: 'Catppuccin',
            darkSchemeBackgroundColor: '#1e1e2e',
            darkSchemeTextColor: '#cdd6f4',
        });
    });

    it('uses the light variant for the light scheme', () => {
        expect(getPaletteChange(false, 'Catppuccin', schemes)).toEqual({
            lightColorScheme: 'Catppuccin',
            lightSchemeBackgroundColor: '#eff1f5',
            lightSchemeTextColor: '#4c4f69',
        });
    });

    it('ignores a palette the scheme does not have', () => {
        expect(getPaletteChange(true, 'No such palette', schemes)).toBeNull();
    });

    it('changes the whole palette on a site in one edit (three separate edits kept only the last)', () => {
        const settings = makeSettings();
        const change = getPaletteChange(true, 'Catppuccin', schemes)!;
        const edited = {...settings, ...editSiteTheme(settings, URL, 'example.com', change)};
        expect(resolveSiteTheme(edited, URL).theme).toMatchObject(change);

        // three separate changes computed from the same settings: the last one wins
        const stale = Object.entries(change).map(([key, value]) => editSiteTheme(settings, URL, 'example.com', {[key]: value}));
        const lastOnly = {...settings, ...stale[stale.length - 1]};
        expect(resolveSiteTheme(lastOnly, URL).theme.darkSchemeBackgroundColor).toBe(DEFAULT_THEME.darkSchemeBackgroundColor);
    });
});
