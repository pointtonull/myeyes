import {describe, expect, test} from '@jest/globals';

import {
    REMEMBERED_VERDICT_REFRESH_MS,
    REMEMBERED_VERDICT_TTL_MS,
    encodeRememberedDark,
    isRememberedDark,
    planRememberedWrite,
} from '../../../src/utils/remembered-verdict';

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

describe('isRememberedDark', () => {
    test('an entry written now, and one written yesterday, are trusted', () => {
        expect(isRememberedDark(encodeRememberedDark(NOW), NOW)).toBe(true);
        expect(isRememberedDark(encodeRememberedDark(NOW - DAY), NOW)).toBe(true);
    });

    test('no entry, or one that is not ours, is not trusted', () => {
        for (const raw of [null, undefined, '', 'dark', 'dark:', 'dark:abc', 'light:1800000000000', 'true', 'dark:1800000000000 ', 'dark:-5']) {
            expect(isRememberedDark(raw, NOW)).toBe(false);
        }
    });

    test('an entry older than the limit is not trusted, one at the limit is', () => {
        expect(isRememberedDark(encodeRememberedDark(NOW - REMEMBERED_VERDICT_TTL_MS), NOW)).toBe(true);
        expect(isRememberedDark(encodeRememberedDark(NOW - REMEMBERED_VERDICT_TTL_MS - 1), NOW)).toBe(false);
    });

    test('a clock set back by a day is tolerated, an entry from further in the future is not an entry', () => {
        expect(isRememberedDark(encodeRememberedDark(NOW + DAY), NOW)).toBe(true);
        expect(isRememberedDark(encodeRememberedDark(NOW + DAY + 1), NOW)).toBe(false);
    });

    test('a page cannot make an entry that never expires: the time is part of it and has to be a plain number', () => {
        expect(isRememberedDark('dark:9999999999999999', NOW)).toBe(false);
        expect(isRememberedDark('dark:1e15', NOW)).toBe(false);
    });
});

describe('encodeRememberedDark', () => {
    test('round trips through isRememberedDark', () => {
        expect(encodeRememberedDark(NOW)).toBe('dark:1800000000000');
        expect(encodeRememberedDark(NOW + 0.7)).toBe('dark:1800000000000');
    });
});

describe('planRememberedWrite', () => {
    test('a dark page with no entry is written', () => {
        expect(planRememberedWrite(null, true, NOW)).toEqual({set: encodeRememberedDark(NOW)});
        expect(planRememberedWrite(undefined, true, NOW)).toEqual({set: encodeRememberedDark(NOW)});
    });

    test('a fresh entry is left alone, so a daily site is not rewritten on every load', () => {
        expect(planRememberedWrite(encodeRememberedDark(NOW - 1000), true, NOW)).toBeNull();
        expect(planRememberedWrite(encodeRememberedDark(NOW - REMEMBERED_VERDICT_REFRESH_MS + 1), true, NOW)).toBeNull();
    });

    test('an entry from over a day ago is refreshed, one that expired or is not ours is replaced', () => {
        expect(planRememberedWrite(encodeRememberedDark(NOW - REMEMBERED_VERDICT_REFRESH_MS), true, NOW)).toEqual({set: encodeRememberedDark(NOW)});
        expect(planRememberedWrite(encodeRememberedDark(NOW - REMEMBERED_VERDICT_TTL_MS - 1), true, NOW)).toEqual({set: encodeRememberedDark(NOW)});
        expect(planRememberedWrite('something else', true, NOW)).toEqual({set: encodeRememberedDark(NOW)});
    });

    test('a page that needs the theme removes whatever is there, and does nothing when there is nothing', () => {
        expect(planRememberedWrite(encodeRememberedDark(NOW), false, NOW)).toEqual({remove: true});
        expect(planRememberedWrite('something else', false, NOW)).toEqual({remove: true});
        expect(planRememberedWrite(null, false, NOW)).toBeNull();
        expect(planRememberedWrite(undefined, false, NOW)).toBeNull();
    });
});
