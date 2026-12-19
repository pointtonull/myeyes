# 0009. MyEyes! also ships for Chrome, through the Chrome Web Store

Status: proposed (2026-12-19). Nothing is released yet: the Web Store account and the review are Carlos's, and two test
questions (below) are open.

## Context

Carlos uses Firefox, but Chrome and other Chromium browsers have most of the users who would want a dark-by-default
extension. The Dark Reader fork already has a `chrome-mv3` build target (`src/manifest-chrome-mv3.json`, merged with
`manifest.json`; `npm run build -- --chrome-mv3`). The assessment (`../../docs/chrome-port-assessment.md`) called the port
"Easy" from a read of the code; this ADR records what was then built and run.

What is known:

- The release build from a clean `git archive v0.1.6` compiles in 34 s and makes a 1.2 MB zip. Manifest: name `MyEyes!`,
  0.1.6, permissions `alarms`, `fontSettings`, `scripting`, `storage` (`contextMenus` optional), host `*://*/*`, three
  suggested shortcuts (Chrome binds at most four; the rest are bound at `chrome://extensions/shortcuts`). Every permission is
  used in `src/`. `tsc`, 376 unit tests and lint pass. The built service worker uses no DOM-only API outside feature tests.
- LESS community styles are skipped on `__CHROMIUM_MV3__` (`canCompileLess()` is false): a known gap, not a regression.
- The ADR-0004 always-on policy is a macOS Firefox policy file and does not exist for Chrome.

## Decision

1. **Channel: the Chrome Web Store, with Carlos registering the developer account** (one-time US$5) and signing in. Claude
   prepares the listing (`chrome-store/listing.md`), the screenshots (the AMO ones, 1280x800) and the zip, and drives the
   dashboard in his Firefox through FoxMCP only when he says; nothing is submitted without his yes. A GitHub release zip and
   "hold" were the other options he was offered. A `*://*/*` extension can wait days for review.
2. **The package is built from a clean `git archive` of the release tag**, never from the working directory (its
   `build/release/` can hold an older zip).
3. **Testing without a protocol.** The Puppeteer suite (`npm run test:chrome-mv3`) needs the DevTools protocol, which his
   browser rule rules out. `tools/auto_live_check.py --chromium` runs the same page-beacon cases as Firefox against an
   unpacked build in a throwaway-profile Chromium (`tools/chromium_launch.py`: flags only, torn down by exact profile path).
   A visible Chromium ignored `--window-position` and drew a window on his screen, so Carlos allowed **one** headless
   Chromium 138 run for this task (a waiver of the no-headless rule, not a standing one). `--chromium` refuses to run without
   `--allowed`.
4. **No Chrome-only code for now.** The `navigate-to` CSP directive Chrome does not know only logs a warning; removing it
   would be a new version and is not needed to load.
5. **The Web Store listing is a new channel with its own text**, not the AMO text: no Markdown, Chrome shortcut wording, and a
   privacy policy line for Chrome (PRIVACY.md still speaks of Firefox's update checks only).

## Consequences

- The one headless run (26 cases, release build) loaded the extension in every launch and gave the expected verdict in 18
  cases. Two cases (`slow`, `lazy`: a natively dark page whose picture is still loading) stayed themed, where Firefox takes the
  theme off again in its re-check after `load`; the cause is not found (neither the help tab nor the shorter viewport looks
  likely from the code; the doc has the detail). Six `revisit*` cases (ADR-0007) could not be judged because headless Chromium never saw
  `prefers-color-scheme: dark`. The `wake` case passed but the worker was never stopped, so the recovery of a stopped
  service worker is untested. Popup and settings, keyboard commands, AI Enhance and Google Chrome 159 itself are untested.
- That run cost two things worth knowing: a fresh profile makes the **release** build open its help page
  (`github.com/pointtonull/myeyes`) in a tab in front of the test page, which made 26 unplanned github.com fetches and may
  have made the test page a background tab; and the release build prints no detector log.
- Publishing before those are resolved would ship a build that is only partly tested in Chrome. That is Carlos's call. The
  listing describes the product as it is in Firefox (shortcuts, on-screen confirmation, AI Enhance, Auto leaving a dark
  page alone); the assessment doc is the list of what was not verified in Chrome, and `slow`/`lazy` bear on the last claim.
- `AI Enhance` calls `tabs.captureVisibleTab` with only the `*://*/*` host permission. Chrome's `tabs` reference says the
  method needs "the <all_urls> permission or the activeTab permission" and does not say whether a pattern like `*://*/*`
  counts (read 2026-12-19). It is untested, and if Chrome refuses, the fix is a manifest change (`activeTab` or
  `<all_urls>`, which widens permissions) and a new version.

## Revisit when

- Carlos allows another headless run: use the debug build (no help tab, detector logged) to settle `slow` and `lazy`, and a
  worker that is really stopped (the log shows `Welcome to MyEyes!` twice).
- A Chrome user reports the page flashing white or a theme that does not come back: a service-worker wake-up bug is the
  first suspect.
- The Web Store rejects the CSP, the host permission or the single-purpose text.
- Chrome 159 stops honouring `--load-extension`: the live check then needs another way to load a build.

## Evidence

- `docs/chrome-port-assessment.md`, "Unverified": the build, the static checks and the one run.
- `tools/auto_live_check.py --chromium`, `tools/chromium_launch.py` and `tests/tools/test_chromium_launch.py` (69 tool
  tests pass).
- `chrome-store/listing.md`: the listing text and the permission justifications, each checked against `src/`.
