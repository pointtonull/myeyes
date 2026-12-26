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
  cases. Two cases (`slow`, `lazy`: a natively dark page whose picture is still loading) stayed themed. A second headless run
  (debug build, Carlos's yes, 2026-12-19) and a Firefox re-run found the cause: headless Chromium's viewport was 1366x544
  against Firefox's 1366x683, and those two pages sit at the detector's threshold (0.082 and 0.086 against 0.08); Firefox at
  1366x544 fails them the same way. It is the test window, not a Chrome defect, and the theme stays on, the cautious side.
  A fourth run at 1366x683 (2026-12-20) gave the expected verdict for both.
  Six `revisit*` cases (ADR-0007) could not be judged because headless Chromium never saw
  `prefers-color-scheme: dark`. The `wake` case passed twice but the worker was never stopped, so the recovery of a stopped
  service worker is untested. Popup and settings, keyboard commands, AI Enhance and Google Chrome 159 itself are untested.
- That run cost two things worth knowing: a fresh profile makes the **release** build open its help page
  (`github.com/pointtonull/myeyes`) in a tab in front of the test page, which made 26 unplanned github.com fetches and may
  have made the test page a background tab; and the release build prints no detector log. The launcher has blocked
  non-loopback hosts since (2026-12-19). A third run (2026-12-20) showed that leaves 127.0.0.1 pages working; the blocking
  itself is still unseen, and the help tab still opens.
- Publishing before those are resolved would ship a build that is only partly tested in Chrome. That is Carlos's call. The
  listing describes the product as it is in Firefox (shortcuts, on-screen confirmation, AI Enhance, Auto leaving a dark
  page alone); the assessment doc is the list of what was not verified in Chrome. `slow`/`lazy` no longer count against the
  last claim (they are the test window's height), but ADR-0007's remembered-dark Auto is unjudged in Chrome.
- `AI Enhance` calls `tabs.captureVisibleTab`, and the Chrome manifest had only the `*://*/*` host permission. Chrome's `tabs`
  reference says the method needs "the <all_urls> permission or the activeTab permission" and does not say whether
  `*://*/*` counts. Chromium's `PermissionsData::CanCaptureVisiblePage` (read 2026-12-19) accepts the all-URLs case only if
  a granted pattern's `match_all_urls()` is true, which the page I could read does not define; I expect it to be true for
  the literal `<all_urls>` only. So **`activeTab` was added to `src/manifest-chrome-mv3.json`** (Carlos, 2026-12-19: "better
  fix it before submitting"). Chrome grants it for the current tab when the user clicks the toolbar button or presses a
  shortcut, and AI Enhance only runs on such a press (`enhance` in `background/extension.ts`); it adds no install warning and
  no host access beyond the existing `*://*/*` for web pages. The Firefox manifest is unchanged. The fix is **not tested in
  Chrome** (no way to without another browser run), and the zip built from tag `v0.1.6` does not have it, so the Chrome zip
  comes from `main` instead: PR #25 (merge commit `65c5ceec8`, 2026-12-19, with the `PRIVACY.md` text) put the manifest line and
  the privacy text on `main`. That tree is `v0.1.6` plus #23 (`updates.json`) and #24 (the chatgpt.com and capcut.com config), so
  the Chrome zip is not the Firefox 0.1.6 source. It keeps the version 0.1.6, which both browsers share
  (`src/manifest.json`); no tag has been made for it.
- **Submitted 2026-12-19** (Carlos: "fill it, and submit"): item `jijjnfgoeenpghcobiknjjdabfjmfelm`, zip from `65c5ceec8`
  (1,218,371 bytes), status "Pending review", set to publish automatically after review. The dashboard warned that the
  broad host permission may mean an in-depth review (`activeTab` alone cannot darken a page before it paints), and the
  submission went on. The contact email `point.to@gmail.com` is public and verified. The EEA trader declaration on the
  Settings page is "non-trader" (Carlos, 2026-12-19; saved through the dashboard). The store listing text is in `chrome-store/listing.md` (its `activeTab` justification
  was entered without the "NOT tested" note, which is for us, not the reviewer).
- **0.1.8 submitted 2026-12-26** (Carlos: "signed in, go ahead and upload"; the task he wrote said to submit): zip built by
  `just myeyes publish-chrome v0.1.8` from the tag (`releases/myeyes-0.1.8-chrome-mv3.zip`, 1,244,293 bytes, sha256
  `4db7fd1b…205e`, permissions as in 0.1.6), the report page tried in Chrome first (adr/0013). Entered with it: **Web history**
  and **Website content** ticked in the data-use form (the three certifications stay ticked), the `activeTab` and host
  justifications now say a report is the one case where something leaves the browser, and the description's PRIVATE
  paragraph is the one in `chrome-store/listing.md` (the old one said nothing is ever sent to the author). Status "Pending
  review", publish automatically after review. The item had been public at 0.1.6.

## Revisit when

- Carlos allows another headless run (all his allowances are spent): find a way to see a really stopped worker (the log
  shows `Welcome to MyEyes!` twice); the 54 s of idleness did not stop it.
- A Chrome user reports the page flashing white or a theme that does not come back: a service-worker wake-up bug is the
  first suspect.
- The Web Store rejects the CSP, the host permission or the single-purpose text.
- Chrome 159 stops honouring `--load-extension`: the live check then needs another way to load a build.

## Evidence

- `docs/chrome-port-assessment.md`, "Unverified": the build, the static checks and the four runs.
- `tools/auto_live_check.py --chromium`, `tools/chromium_launch.py` and `tests/tools/test_chromium_launch.py` (the tool
  tests pass).
- `chrome-store/listing.md`: the listing text and the permission justifications, each checked against `src/`.
