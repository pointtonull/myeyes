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
    goes on at once and the entry is removed.
  - The detector cannot judge a page without content (an empty single-page-app shell, which is what
    Calendar or Gmail send first), so the hold looks at the page's own **canvas colour**
    (`looksDarkForNow`: the root and body backgrounds over the default white, or, with neither, the
    text colour; a declared `color-scheme: dark` counted by itself until 2026-12-18, see adr/0001)
    every `HOLD_PEEK_MS` (300 ms). It still reads dark: keep waiting, the verdict comes with the
    content (at `load` at the latest). It does not: the theme goes on, as it did before this ADR. (The
    strict test of the detector is no use here: its sample points land on the root, whose transparent
    background and default dark text it reads as "light" while the body paints the canvas dark.)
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
  removed and the next visit is as before. The page is uncovered for as long as the first theme message
  takes to arrive, which is the time the fallback colour used to stay on the page. In the headless
  harness (every number below is from it; none is from his window):
  - **Extension awake**: 24 to 28 ms over six runs (`revisitturned`, a page that can be judged at
    once); the first message of `warm` came at 30 ms.
  - **First page after the browser starts**: the first message of `chips` and `dark`, where each case
    has its own fresh Firefox, came at 486 to 497 ms in one suite run and 527 to 529 ms in the next.
    This is the worst case for a remembered-dark site that turned light.
  - **A white empty shell nothing can judge** (`revisitshellturned`, awake): uncovered for 317 to
    320 ms in three runs, which is the first peek (`HOLD_PEEK_MS` plus a few ms). On a fresh browser
    it would be the wait for the first message plus that peek; not measured.

  Headless paints no frame, so these are times nothing covered the page, not a seen frame. The
  numbers in a real window are not measured. `HOLD_PEEK_MS` is a choice, not a measurement. It is not
  shorter because a peek at the time the message arrives would find the page's own stylesheet not loaded
  yet, read "not dark" and apply the theme on every visit, which is today's behaviour.
- **A dark shell whose styling is slow** (a stylesheet that has not loaded at the first peek) reads
  "not dark" and gets the theme, as before this ADR; the detector's verdict then removes it. How often
  that happens on real sites is not measured.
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

- A remembered-dark site is seen bright for a visible time: shorten `HOLD_PEEK_MS`, or keep the fallback
  colour for the first look after a long absence, or remember the verdict for fewer days.
- A remembered-dark app still shows the theme on its shell: the page's styling arrives later than the
  first peek; peek again sooner for the first second, or watch for the stylesheet.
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
- `tools/auto_live_check.py`, the `revisit*` cases, in a throwaway headless Firefox with the page seeing
  `prefers-color-scheme: dark` (his Firefox profile sets `layout.css.prefers-color-scheme.content-override`
  to 0 and macOS is in Dark mode, so `fallback.js` does flatten his dark pages), the report taken from the second visit (sessionStorage cleared, the origin's localStorage
  kept), debug build, 2026-12-14. "Covered" is the theme or the flat fallback colour being on the page:

  | case | before this ADR | after |
  |---|---|---|
  | `revisit` (dark page, visited again) | WRONG: covered from 0 to 36 ms, 30 changes to the page | ok: nothing covers it, no change to the page at all |
  | `revisitstream` (dark app, empty shell for 3 s) | not run on the old build (`stream`, its first visit, has the theme on for 2.1 to 2.6 s) | ok: nothing covers it. With a plain 300 ms cap and no look at the canvas it was WRONG: covered from 319 ms to 2991 ms |
  | `revisitlight` (white page) | themed, covered 0 to 27 ms | the same |
  | `revisitturned` (dark, then white at once) | themed, covered from 0 ms | themed; nothing covered it for the first 24 to 28 ms (six runs) |
  | `revisitshellturned` (dark, then a white empty shell) | not run on the old build | themed; nothing covered it for the first 317 to 320 ms (three runs) |

  The old-build numbers are from a copy of the build without the change (`revisit`, `revisitlight`,
  `revisitturned`); the other rows are the working tree.
- No regression in the other cases: the whole `tools/auto_live_check.py` suite, 19 cases, all ok on the
  final build (2026-12-14, 223 s for the suite, 24 s for the build). `flip` bright for 2.07 s (2.1 to
  2.2 s in adr/0001), `stream` has the theme on for 2.39 s (2.1 to 2.6 s there), the other left-alone
  cases 0 ms, `late` 0 ms (1.0 s in an earlier run of the same build: 0 or 1 s there, depending on when
  the first look lands). Also 366 unit tests, `tsc` (src and tests) and eslint clean.
- **Not tested**: a real window (headless paints no frame, so "bright for 24 ms" is the time nothing
  covered the page); the held look and the canvas peek on real sites (a shell whose stylesheet is slow);
  a site set to Enabled or Disabled while a hold is pending; a page that stays empty for good; Chrome (only
  the Firefox build was run).
