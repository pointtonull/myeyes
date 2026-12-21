import UserStorage from '../../../src/background/user-storage';
import {DEFAULT_SETTINGS, DEFAULT_THEME, GOOGLE_DOCS_CONTRAST} from '../../../src/defaults';
import type {UserSettings} from '../../../src/definitions';
import {ThemeEngine} from '../../../src/generators/theme-engines';
import {resolveSiteTheme} from '../../../src/utils/named-themes';

let mockStored: Partial<UserSettings> = {};

jest.mock('../../../src/background/utils/extension-api', () => ({
    readLocalStorage: jest.fn(async (defaults) => ({...defaults, ...mockStored})),
    readSyncStorage: jest.fn(async (defaults) => ({...defaults, ...mockStored})),
}));

const SHEETS = 'https://docs.google.com/spreadsheets/d/abc/edit';

function docsEntry(over: object = {}) {
    return {
        url: ['docs.google.com'],
        theme: {...DEFAULT_THEME, engine: ThemeEngine.cssFilter},
        builtIn: true,
        ...over,
    };
}

async function load(stored: Partial<UserSettings>): Promise<UserSettings> {
    mockStored = {schemeVersion: 2, ...stored};
    (UserStorage as any).settings = undefined;
    (UserStorage as any).loadBarrier = undefined;
    await UserStorage.loadSettings();
    return UserStorage.settings;
}

describe('Google Docs and Sheets built-in theme', () => {
    it('softens the CSS filter on a new install, for Google only', () => {
        const sheets = resolveSiteTheme(DEFAULT_SETTINGS, SHEETS).theme;
        expect(sheets.engine).toBe(ThemeEngine.cssFilter);
        expect(sheets.contrast).toBe(GOOGLE_DOCS_CONTRAST);
        expect(resolveSiteTheme(DEFAULT_SETTINGS, 'https://a.sharepoint.com/x').theme.contrast).toBe(100);
    });

    it.each([true, false])('softens the stored built-in entry (sync settings: %s)', async (syncSettings) => {
        const settings = await load({syncSettings, customThemes: [docsEntry()]});
        expect(resolveSiteTheme(settings, SHEETS).theme.contrast).toBe(GOOGLE_DOCS_CONTRAST);
    });

    it('leaves a site the user tweaked alone', async () => {
        const settings = await load({syncSettings: true, customThemes: [docsEntry({builtIn: undefined})]});
        expect(resolveSiteTheme(settings, SHEETS).theme.contrast).toBe(100);
    });
});
