/**
 * MyEyes! Auto: what a visit to a site leaves for the next one (adr/0007). Pure: no storage, no DOM
 * (tests: tests/unit/utils/remembered-verdict.tests.ts); inject/cache.ts does the reading and writing.
 *
 * Only one thing is remembered: the page was dark by itself, so Auto left it alone. A page that needed
 * the theme leaves nothing (no entry is the default). The next visit then does not have to guess:
 * it skips the flat fallback colour of fallback.js and looks at the page before putting the theme on,
 * so a page that is still dark is not touched at all. The look is still made, so a site that turned
 * light is themed as soon as the look says so; the memory only decides what happens until then.
 */

/** Key in the page origin's localStorage: readable at `document_start`, before the first paint. */
export const REMEMBERED_VERDICT_KEY = '__myeyes__alreadyDark';

/** An entry older than this is not trusted: the site may have changed since. */
export const REMEMBERED_VERDICT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** A visit refreshes the entry only when it is older than this, so a daily site is not rewritten on every load. */
export const REMEMBERED_VERDICT_REFRESH_MS = 24 * 60 * 60 * 1000;

/** A clock set back by a day or less is tolerated; an entry from further in the future is not an entry. */
const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

const PATTERN = /^dark:(\d{1,15})$/;

/** The time (ms since the epoch) the entry was written, or null when it is not one of ours. */
function writtenAt(raw: string | null | undefined): number | null {
    const match = typeof raw === 'string' ? PATTERN.exec(raw) : null;
    return match ? Number(match[1]) : null;
}

export function encodeRememberedDark(now: number): string {
    return `dark:${Math.floor(now)}`;
}

/** Was the page dark by itself at an earlier visit, recently enough to rely on it? */
export function isRememberedDark(raw: string | null | undefined, now: number): boolean {
    const at = writtenAt(raw);
    if (at === null) {
        return false;
    }
    const age = now - at;
    return age >= -CLOCK_SKEW_MS && age <= REMEMBERED_VERDICT_TTL_MS;
}

export type RememberedWrite = {set: string} | {remove: true} | null;

/**
 * What a verdict does to the entry. A dark page is written (or refreshed when the entry is missing, not
 * ours, expired, or from over a day ago); a page that needs the theme removes the entry, whatever it
 * says. `null`: leave it as it is.
 */
export function planRememberedWrite(raw: string | null | undefined, dark: boolean, now: number): RememberedWrite {
    if (!dark) {
        return raw === null || raw === undefined ? null : {remove: true};
    }
    const at = writtenAt(raw);
    const fresh = at !== null && isRememberedDark(raw, now) && Math.abs(now - at) < REMEMBERED_VERDICT_REFRESH_MS;
    return fresh ? null : {set: encodeRememberedDark(now)};
}
