import {readFileSync} from 'node:fs';

import ConfigManager from '../../../src/background/config-manager';
import {readText} from '../../../src/background/utils/network';
import {getDetectorHintsFor} from '../../../src/generators/detector-hints';
import {CONFIG_URL_BASE} from '../../../src/utils/links';
import {rootPath} from '../../support/test-utils';

jest.mock('../../../src/background/user-storage', () => ({}));
jest.mock('../../../src/background/utils/network', () => ({readText: jest.fn()}));

// What Dark Reader still ships for the two sites #24 removed (adr/0001)
const UPSTREAM: {[file: string]: string} = {
    'dark-sites.config': 'capcut.com\n',
    'detector-hints.config': 'chatgpt.com\n\nTARGET\nhtml\n\nMATCH\n[data-color-scheme="dark"]\n',
};

// MyEyes!: "Synchronize sites fixes" must not bring back what we removed (adr/0001)
test('Synchronize sites fixes keeps the bundled dark list and detector hints', async () => {
    const requested: string[] = [];
    jest.mocked(readText).mockImplementation(async ({url}) => {
        requested.push(url);
        const file = url.slice(url.lastIndexOf('/') + 1).split('?')[0];
        return url.startsWith(CONFIG_URL_BASE)
            ? UPSTREAM[file] || ''
            : readFileSync(rootPath('src/config', file), 'utf8');
    });

    await ConfigManager.load({local: false});

    expect(ConfigManager.isURLInDarkList('https://www.capcut.com/my-edit')).toBe(false);
    expect(getDetectorHintsFor('https://chatgpt.com/c/1234', ConfigManager.DETECTOR_HINTS_RAW!, ConfigManager.DETECTOR_HINTS_INDEX!)).toBeNull();
    // the other four files still come from Dark Reader
    expect(requested.filter((url) => url.startsWith(CONFIG_URL_BASE))).toHaveLength(4);
});
