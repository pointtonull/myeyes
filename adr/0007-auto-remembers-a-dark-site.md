# 0007. Auto remembers that a site was dark, and does not touch it the next time

Status: accepted (2026-12-14)

## Context

Auto (the Enabled / Auto / Disabled site mode plus the dark-theme detector, adr/0001) decides per
page load, from nothing. On a page that is dark by itself that costs two things every visit, even for a
site opened every day:

1. `fallback.js` flattens every background to `#181a1b` from `document_start` until the verdict (about
   130 ms warm, 450 ms cold; only when the system prefers dark and the tab's sessionStorage has no
   verdict yet, adr/0001 Evidence).
2. The theme goes on before the verdict and comes off again (never painted when the page has height by
   the time the extension answers; seconds on a single-page app whose shell is empty).

Carlos's request: it should be more responsive; a page already visited should use the last setting
that worked at once; and "the evaluation should be done in parallel in the background if possible",
maybe on a hidden render of the page with other parameters, applied only if they beat the current
setting.

## Decision

**Remember one bit per site: the page was dark by itself and Auto left it alone.**

- Where: the key `__myeyes__alreadyDark` in the page origin's **localStorage**, value `dark:<ms>`
  (`utils/remembered-verdict.ts`, pure, unit tests; `inject/cache.ts` is the storage shell). It is the
  only store a content script can read synchronously at `document_start`: the extension's own storage is
  asynchronous and answers after the first paint, and upstream's `wasEnabledForHost` is a sessionStorage
  key (a new tab forgets it, and CLEAN_UP writes `false` into it), so neither can be the memory.
- What is not remembered: a page that needed the theme leaves no entry (no entry is the default, so the
  light case costs nothing and keeps today's behaviour). Sites with detector hints are never remembered
  (their hint decides). Frames are never remembered (a frame's verdict is not judged, and a third
  party's storage is partitioned).
- Who writes: only the detector's verdicts. Dark writes (or refreshes an entry older than a day); a
  light verdict, or the page turning light after an early dark verdict, removes it.
- How long: 30 days. A clock set back by up to a day is tolerated. The entry must match
  `^dark:\d{1,15}$` and be inside that window, so a page cannot write an entry that never expires.
- Use, on the next visit of a top frame with a fresh entry:
  - `fallback.js` does not flatten the page.
  - `showTheme` (`inject/index.ts`) **holds the first theme message of the document** and runs the
    detector first. Dark: nothing was ever put on the page, nothing is taken off. Light: the held theme
    goes on at once and the entry is removed. The hold ends after `HOLD_MAX_MS` (300 ms) when the
    detector cannot judge yet (an empty shell): the theme goes on then, as it did before this ADR.
  - Only the first theme message is held, and only when the site is in Auto (`detectDarkTheme`).
    Enabled and Disabled sites are unchanged.

**Not built: the hidden render that tries other parameters.** A hidden tab or iframe fetches the URL
again, with the side effects of a real visit on logged-in pages (read receipts, one-time links,
analytics, rate limits), and many pages refuse to be framed. What it would add is already there: the
probe measures the page with and without the theme in one synchronous task that never paints
(`utils/brightness-effect.ts`), and the remembered verdict is the "setting learned the last time".

## Consequences

- A site that was dark and still is: no flat fallback colour, no theme on and off, no change to the
  page at all.
- **A remembered-dark site that turned light** (a redesign, a theme switch) loses the fallback colour
  that used to cover it from `document_start`: it is bright until the theme arrives, once; the entry is
  removed and the next visit is as before. In the headless harness that gap was 24 ms (`revisitturned`;
  the page is covered from 0 ms without this ADR). Headless cannot paint, so this is the time nothing
  covered the page, not a seen frame; it is not measured in a real window. A page the detector cannot
  judge yet (an empty shell) stays uncovered for `HOLD_MAX_MS` at most. 300 ms is a choice, not a
  measurement: for this user a theme that goes on and comes off a dark page costs less than white.
- **The held look is more lenient than the full test.** With no theme on the page there is no "after"
  number, so a page whose "before" brightness is at most `DARK_ENOUGH` (0.08) is left alone. The normal
  flow also asks that the theme would not lower it by `MIN_DROP` (0.05) and so themes a page of about
  0.03 to 0.08 that the held look leaves alone. Not measured on real sites.
- The page can read and delete the key, as it can the sessionStorage key upstream already writes; it
  shows that the extension is installed (as upstream's key does) and lets a site opt itself out of the
  fallback colour, nothing more. Clearing a site's data forgets the verdict (today's behaviour). Storage
  that is blocked or full: no memory, today's behaviour.
- A site set to Enabled keeps a stale entry until the detector next looks at it (the detector does not
  run on Enabled sites). The cost is only that the flat fallback colour is not shown there; the theme
  arrives as usual.
- A shell page that flaps between light and dark behaves as before: the detector's own re-checks
  decide, and each of them rewrites the entry.

## Revisit when

- A remembered-dark site is seen bright for a visible time: shorten `HOLD_MAX_MS`, or keep the fallback
  colour for the first look after a long absence, or remember the verdict for fewer days.
- A page of about 0.03 to 0.08 mean brightness is left light because of the held look: run the held look
  with the theme sheets on (as the normal flow) when the entry is older than some days.
- The verdict should survive "clear site data" or follow Carlos across his browsers: it would have to
  live in the extension's storage and be handed to `fallback.js` through a different channel (a content
  script registered per host), which asks for more permissions; not done.
- Carlos still sees a blink on a site that needed the theme: that path is unchanged (the fallback colour
  covers it until the theme arrives) and its cost is the extension's response time, which is a different
  problem from this one.
- A hidden render is wanted after all: only for pages that are public (no cookies sent) and with the
  evidence that the remembered setting is often wrong; until then the probe and this memory do the job.

## Evidence

- `tests/unit/utils/remembered-verdict.tests.ts` (10 tests): trust and expiry, entries that are not
  ours, clock skew, numbers a page could craft, the write plan.
- `python3 tools/auto_live_check.py --case revisit --case revisitlight --case revisitturned` in a
  throwaway headless Firefox with the page seeing `prefers-color-scheme: dark` (as on Carlos's Mac), the
  report taken from the second visit (sessionStorage cleared, the origin's localStorage kept), debug
  build, 2026-12-14:

  | case | before this ADR | after |
  |---|---|---|
  | `revisit` (dark, visited again) | WRONG: covered from 0 to 36 ms by the fallback colour and the theme, 30 changes to the page | ok: no change to the page at all |
  | `revisitlight` (white, visited again) | themed, covered 0 to 27 ms | the same, 0 to 26 ms |
  | `revisitturned` (dark, then white) | themed, covered from 0 ms | themed, but nothing covered it for the first 24 ms |
