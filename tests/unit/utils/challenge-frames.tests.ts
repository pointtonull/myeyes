import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {CHALLENGE_FRAME_PATTERNS} from '../../../src/utils/challenge-frames';

const MANIFESTS = ['manifest.json', 'manifest-firefox.json', 'manifest-chrome-mv3.json'];

interface ContentScript {
    js: string[];
    all_frames?: boolean;
    exclude_matches?: string[];
}

function contentScripts(file: string): ContentScript[] {
    return JSON.parse(readFileSync(join(__dirname, '../../../src', file), 'utf8')).content_scripts;
}

describe('challenge frames stay untouched (adr/0020)', () => {
    test('the list names Cloudflare\'s challenge host', () => {
        expect(CHALLENGE_FRAME_PATTERNS).toEqual(['*://challenges.cloudflare.com/*']);
    });

    test.each(MANIFESTS)('%s: every content script that runs in all frames excludes them', (file) => {
        const inFrames = contentScripts(file).filter((script) => script.all_frames);
        expect(inFrames.length).toBeGreaterThan(0);
        inFrames.forEach((script) => {
            expect([script.js, script.exclude_matches]).toEqual([script.js, [...CHALLENGE_FRAME_PATTERNS]]);
        });
    });

    test('the MV3 registration reads the same list', () => {
        const source = readFileSync(join(__dirname, '../../../src/background/content-script-manager.ts'), 'utf8');
        // both registered scripts (the MAIN-world proxy and the ISOLATED content scripts)
        expect(source.match(/excludeMatches: \[\.\.\.CHALLENGE_FRAME_PATTERNS\]/g)).toHaveLength(2);
        expect(source.match(/allFrames: true/g)).toHaveLength(2);
    });
});
