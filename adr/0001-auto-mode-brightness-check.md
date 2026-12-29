# 0001. Auto mode applies the theme only when it changes the total brightness considerably

Status: accepted (2026-11-28)

## Context

Auto means "darken the page unless it is already dark". Dark Reader's detector
(`src/inject/detector.ts`, `hasBuiltInDarkTheme`) samples at most 16 points and answers
"light" at the first opaque light background. It runs once, as soon as the page has some
style, and never looks again.

Reported on calendar.google.com, which now ships a native dark theme: Auto darkened it a
second time. Two weaknesses fit that: a pastel event chip under one sample point is enough
to say "light", and the first check can land on a loading shell before the site's own dark
theme is applied.

Carlos has photophobia, so the fix cannot work by painting the page bright and measuring
it. `tabs.captureVisibleTab` was rejected for that reason: it paints the un-themed page,
only works on the active tab, and is heavy.

## Decision

Keep the strict test, and when it says "light" let the brightness of the whole viewport
decide (`src/utils/brightness-effect.ts`, `src/inject/brightness-probe.ts`):

- **Measure from computed styles, not pixels.** A 16×10 grid; each cell's colour is the
  background composited from everything stacked under the cell centre
  (`elementsFromPoint`). The metric is the area-weighted mean linear luminance (`toLuma`
  from `glare-metric`).
- **Before and after in one synchronous task.** The theme's sheets are switched off, the
  page measured, the sheets switched on, the page measured again. The browser never paints
  in between, so no un-themed frame is shown.
- **The look without the theme switches transitions off** (2026-12-18, `withoutTheme`). A page may
  transition the properties the theme changes, and a computed value read right after the change is
  then still the themed one: the detector judged its own theme and called the page dark. The
  common case is the reduced-motion reset (`*, ::before, ::after { transition-duration: .01ms
  !important }`), which makes every property transition, and Carlos's Mac has reduce motion on
  (reported on a jobs.ashbyhq.com page). While the sheets are switched, a sheet of our own sets
  `transition: none !important` on everything, with an id's specificity so that it outranks the
  page's rules. `none`, not a zero duration: with a zero duration the transitions already running
  (started when the theme went on) stayed, and the real page still measured 0.010. The themed
  styles are computed again **before** the sheet is removed, or the page would fade from its
  un-themed colours to the themed ones: a white flash. Upstream's `rgb(24, 26, 27)` guard in
  `hasBuiltInDarkTheme` met the same effect ("Probably a browser bug") and stays.
- **A page's declaration that it is dark is not believed** (2026-12-18). Upstream skipped the
  look for a `color-scheme: dark` (meta or property), a `dark` class or `data-theme="dark"`. A
  next-themes site puts class and property on `<html>` when the system is dark, whatever its
  colours are, and one reported here defines its "dark" variables as white, so Auto left a white
  page alone. Now the paint decides, as for any page. A declaration that it is **light** is still
  final: believing it keeps the theme on.
- **Asymmetric and conservative.** What computed styles cannot show (images, video, canvas,
  iframes, gradients, colours that do not parse) counts as white, **weighted by the share of
  the cell its box covers** (amended 2026-12-11; before, the whole cell). An avatar or icon
  button of 20×20 px is a few percent of a cell of about 85×77 px; a hero picture, or a
  gradient on a wrapper, is all of it. The element's `getBoundingClientRect` gives the share;
  the rest of the cell is what is stacked under the element (its own colour does not count
  outside its box), and translucent layers above it cover both parts. The two are mixed in
  linear light (`meanLuminanceBlended`), never as sRGB bytes: 30% white on a dark cell is
  about 0.30, mixed bytes would say 0.10. The root and the body weigh the whole cell (their
  background paints the canvas whatever their box is), and a box that is empty, does not reach
  the cell or is not a number weighs the whole cell. Shares of several unreadable elements at
  one centre add up, capped at the cell: nested boxes are over-counted, never under-counted.
  The theme is dropped only
  when the page is already dark (`DARK_ENOUGH` = 0.08, about L\* 34) **and** the theme
  drops the brightness by less than `MIN_DROP` = 0.05. A bright "before" always keeps the
  theme, so an unfinished "after" cannot talk the theme away.
- **A page another extension inverts is read as painted** (2026-12-11). Stylus' dark themes
  darken a light page with `html { filter: invert(90%) hue-rotate(180deg) }` (Firefox writes
  `invert(0.9)`). Computed colours ignore a filter on an ancestor, so the page read the
  opposite of what the screen showed, in both directions: a light page that paints dark was
  themed, and the theme's dark colours came out bright through the filter (the reported
  calendar.google.com white-out); a dark page that paints light was skipped as "already dark".
  Now the probe inverts each readable layer by what its own filter and its ancestors' filters
  invert together (`invertedBy`, from `utils/css-filter`), and the canvas by the root's: a root
  filter inverts the whole canvas, the default white included (headless Firefox screenshots:
  a page with no background anywhere under `invert(0.9)` paints 25). The invert is affine in the
  colour, so inverting each layer and then compositing is the same as the other way round. The
  stand-in for what cannot be read (pictures, gradients) is **not** inverted: it is an
  assumption about pixels, and an image another extension filters back is unknown either way.
  `hue-rotate` is not modelled (it keeps greys). When the root or the body inverts by at least
  half (`pageIsInverted`, read with the theme's sheets off), the shortcuts that read computed
  colours are skipped and the probe decides alone: the `color-scheme` meta (the `dark` class and
  `data-theme` were skipped too, until they stopped being shortcuts at all, 2026-12-18), and the
  strict sampling in `hasBuiltInDarkTheme`, which also lost
  upstream's `filter.includes('invert(1)')` guess ("a root inverted by 100% is a dark page").
  Detector hints are not touched. The "after" is read through the same inversion, so the
  theme's darker colours show as a brighter page, never as a drop: a page that paints dark
  stays "not needed".
- **Filter engines** invert in the compositor, so their "after" cannot be measured: the
  dark "before" decides alone. (Since the probe reads a root filter, a filter engine's "after"
  is read through its own `invert(100%)` and a dark page reads brighter, not darker: the
  verdict is the same.)
- **The first check does not wait for `load`** (amended 2026-12-10). It runs as soon as the
  body has content and some style, watching the whole tree (an SPA builds its page inside
  `#app`, not as a new child of the root). Waiting for `load` left an already-dark page
  themed for the whole load.
- **One re-check** 1 s after `load`, for pages whose dark theme lands after their scripts
  run. A page judged light is not watched for later changes (a dark one is, below). Switching a site to Enabled stops a pending
  re-check (`src/inject/index.ts`), so it cannot undo the user's choice.
- **The same re-check the other way round** (2026-12-10). A page judged dark *before* `load`
  (a dark splash in front of a light app) is looked at once more 1 s after `load`; if it is
  light then, the content script sends `DARK_THEME_NOT_DETECTED` and the background undoes
  the verdict: every frame is "not dark" again and gets its message rebuilt from the current
  settings, with the detector off, so there is no third look. A verdict from a `light`
  `color-scheme` meta or a detector hint is final. The re-check has its own timer apart from `stopDarkThemeDetector`, because the
  background answers every dark verdict with a CLEAN_UP that stops the detector. In this look
  pictures, video, canvas and frames count as black, not white: pictures that arrive after the
  first look are content, and a page that really turned light shows it in its backgrounds.
- **A page judged dark is watched for the rest of its life** (amended 2026-12-29, ankiweb.net).
  A single-page app can show a dark view and navigate, in the same document, to a light one:
  anki-tab's dark Settings view on ankiweb.net is judged dark, and the deck list that SvelteKit
  shows when Settings is left is white (`#eee`, `#fff`, `#efefef` rows) with the theme off, because
  that is no new document and so no new verdict. Now every dark verdict starts a watch: after
  the look at `load` + 1 s, at once for a verdict taken after `load`, and after the re-check that
  turns a light verdict dark. The watch looks again, 1 s after the trigger and at most once a
  second, when an attribute of `<html>` or `<body>` changes (a class or `data-theme` that switches
  the colours; not the extension's own `data-darkreader*` / `data-myeyes*` marks), when the address
  changed by the time the document changes (what a `history.pushState` navigation shows, as it fires
  no event), or on `popstate` / `hashchange`. The look is the same black-media look; a light result
  sends `DARK_THEME_NOT_DETECTED` as above and ends the watch. No new permission (`webNavigation`
  is not needed). Content that changes without the root, body or address changing (a feed, a clock,
  a chat) never sets it looking, and a quiet page costs no timer. The first version watched every
  attribute and child-list change of the document: the look itself appends and removes a style
  element on the root (`withoutTheme`), so it set the next look going, one a second for as long as
  the page lived; `darkpoke` of `tools/auto_live_check.py` counts the looks (5 then, 2 now). Checked
  by the `spaflip` (verdict after `load`), `spaslow` (before `load`) and `spalate` (by the re-check)
  cases, each of which stayed white before the change. They run a synthetic page, not
  ankiweb.net itself: its dark Settings view comes from anki-tab, and a hidden FoxMCP tab never
  runs the theme.

## Consequences

- A wrong call errs towards leaving the theme on, never towards a bright page, **except** for
  an early dark verdict (2026-12-10): a page that is dark when first looked at and light
  before `load` is bright from the moment it turns light until the re-check puts the theme
  back (`load` + 1 s + a round trip to the background). That window is the price of not
  holding every verdict back until `load`; Carlos accepted it. It is measured by the `flip`
  case of `tools/auto_live_check.py`.
- A natively dark page with light chips, cards or avatars no longer loses its native theme
  to a second darkening.
- Cost: one extra grid of `getComputedStyle` calls per check, twice at most per page.
- The "dim but not dark" pages (about #808080 and brighter) keep the theme: they are
  above `DARK_ENOUGH`.
- Pages that paint mostly with images or gradients read as white and keep the theme even if
  they are dark in practice. Since declarations are not believed (2026-12-18) that includes such
  a page that says it is dark: it is darkened a second time, never left bright.
- A look without the theme cancels the page's own transitions that happen to be running (they
  jump to their end and fire `transitioncancel`, not `transitionend`). Two looks at most per
  page load, plus the light-declaration check; no page seen to mind.
- Each look adds a `<style class="darkreader darkreader--still">` to the root and removes it in the
  same task, so it is never painted, but a page's `MutationObserver` sees it come and go (the
  harness lists it among the changes of a left-alone page; the `residue` check, what is left once
  the verdict is in, stays empty). Upstream's style manager skips elements with the class
  `darkreader`.
- A natively dark page with many small icons and avatars (Calendar's toolbar and attendee
  pictures) no longer reads light because of them: each weighs its share of a cell, not
  0.006 of the mean.
- The weighting is by cell centre, so it is biased low for small elements (2026-12-11): an
  icon covering a share *s* of a cell is under a centre with probability about *s* and then
  weighs *s*, so it adds about *s*² on average, where the old whole-cell count added about
  *s* (right on average, noisy). A page whose brightness is mostly many small bright
  pictures is therefore read darker than it is. The box is also bigger than the painted
  shape for a rounded avatar (about 27%), which errs the other way.

- Under another extension's inverting filter the theme cannot make the screen darker: it
  darkens computed colours and the filter flips them. So a natively dark page that Stylus
  turned bright (2026-12-11) is no longer skipped, but it is not fixed either: the theme stays
  on a page that stays bright. Only cancelling the filter helps, which AI Enhance does on
  request (`unfilterFix`); Auto does not.
- Before the verdict, `fallback.js` still flattens every background to `#181a1b` (a dark
  system only), and under an inverting root that paints light for the same 130 to 450 ms,
  until the verdict removes it. Not measured.
- The reading does not model `hue-rotate` (greys are kept; a saturated background moves a
  little in luminance), nor a `filter` that blurs, dims or brightens. Detector hints
  (`src/config/detector-hints.config`) still decide as before for the sites that have one.
- A detector hint or a `dark-sites.config` entry is upstream's claim about a site, and nothing
  checks it: when the site changes, the page stays themed (a hint that never matches) or
  untouched (the dark list) until the entry is edited. Two stale ones were removed 2026-12-19,
  the `chatgpt.com` hint and the `capcut.com` dark-list entry, so this check decides for both.
  CapCut's video editor was not looked at: if a dark editor reads as light (video and canvas
  count as white) it is darkened a second time, the cheaper mistake.
- *Synchronize sites fixes* (off by default) replaced both files with Dark Reader's, which
  still carried the two entries. Since 2026-12-20 `dark-sites.config` and
  `detector-hints.config` are never fetched: they always come from the bundle, so a later
  removal holds too, with no second list of removals to keep. The other four files still
  sync. The cost: an entry upstream adds to either file reaches users only when we copy it
  into `src/config/` and release; until then that site is treated like any other.
  `tests/unit/config/config-sync.tests.ts` runs a sync whose upstream side still has both
  entries (seen failing on the loader before the change).

## Revisit when

- Another hint or dark-list entry turns out stale: have the probe check listed sites too,
  instead of removing entries one at a time.
- Upstream's newer dark-list entries or hints are missed with sync on: fetch the two files
  again and drop our removed entries from what arrives.
- A page bright on screen under another extension's filter should be fixed by Auto itself:
  cancel the root's filter as AI Enhance does (`unfilterFix`), with the same check that the
  whole frame does not get brighter. Not done: it changes a page the user themed on purpose.
- A natively dark page is still darkened a second time (look at the
  `brightness without theme X, with Y` log line: it shows both numbers).
- A page that still needs a theme is left light (read the same log line before touching
  `DARK_ENOUGH` or `MIN_DROP`).
- A dark page with many small icons or avatars is still judged light, or a page that is
  bright because of many small bright pictures is judged dark (the weighting is by cell
  centre, see Consequences): take more than one point per cell, or measure media by the
  area of their boxes instead of by what is under a centre.
- A cheap pixel source appears that does not paint a bright frame (for example a
  compositor-level luminance readout).
- A dark page is still themed for a visible time, or a light page stays bright after an early
  dark verdict (the `flip` window): the early check could wait for more than one content
  child, or the re-check could run at `load` and again 1 s later. Not done: no such page seen.
- A dark page is themed again for no reason after a white overlay, modal or flash (a class on the
  body that opens a modal triggers a look, and one light look is enough): ask for two light looks
  in a row, at the price of a second more of white page when it really did turn light. Not done:
  no such page seen.
- A page turns light with no change to the root, the body or the address (a view swapped inside
  the page, same address): trigger on child-list changes too, throttled; the first version did, and
  the cost was a look a second on every page. A page whose root or body attributes change all the
  time (a `style` set on every scroll) gets at most one look a second; not measured.
- The `fallback.js` flattening (about 130 ms warm, 450 ms cold, dark system only) bothers: a
  per-site "dark" verdict kept across visits would skip it, at the risk of a white flash on a
  site that turns light. Done in adr/0007 (the verdict is kept in the origin's localStorage; the
  risk is measured there).

## Evidence

- `tests/unit/utils/brightness-effect.tests.ts`: white page, mostly light page with a dark
  header, Calendar's dark colours against Dark Reader's, pastel chips on a dark page, dim
  page, bright "before", null "after", boundaries around `MIN_DROP`.
- `python3 tools/auto_live_check.py` in a throwaway headless Firefox with the debug build
  (2026-11-28): white page themed, dark-header page themed, natively dark page with chips
  left alone (the old 16-point test said "light" there), white loading shell that turns
  dark after load left alone.
- The real calendar.google.com (a page script in a background tab, read-only, the probe
  ported to JS): week view mean luminance 0.035, month view 0.034, against `DARK_ENOUGH`
  0.08, so the theme is judged redundant. Four of the 160 cells were forced to white (an
  avatar `<img>` and three icon buttons with a `background-image`, each about 30% of a
  cell), which leaves room for about seven more such cells. There is no detector hint for
  calendar.google.com, so the check does run there.
- Audit of "an already-dark page gets no change at all" (2026-12-10, `tools/auto_live_check.py`
  cases dark, warm, slow, stream; throwaway headless Firefox, debug build of the working
  tree): once the verdict is in, nothing of the extension is left on the page (no `darkreader*`
  node, no `data-darkreader*` / `data-myeyes*` attribute, no adopted sheet). Before the verdict
  the theme does go on, and what a person sees depends on when the verdict comes:
  - a page with some height by the time the extension answers: theme on and off inside one
    task (0 ms, never painted), apart from `fallback.js`' flattening of every background to
    `#181a1b` since `document_start` (about 130 ms warm, about 450 ms in a cold browser; only
    when the system prefers dark and the tab's sessionStorage has no "dark" verdict for the
    origin yet);
  - an empty-body shell (single-page app, `scrollHeight` under 32 px): `canCheckForStyle`
    stayed false, and the detector's observer only watched the root's children, so the verdict
    waited for `readyState === 'complete'`. The theme and the image triage ran on the dark page
    for 5.2 s in the `stream` case (content at 3 s, `load` at 6 s).
- After the early check and the re-check after `load` for early dark verdicts (2026-12-10,
  same harness, debug build of the working tree, all 10 cases ok, 277 unit tests, tsc and eslint
  clean): `stream` (content built inside `#app`) has the theme on the dark page for 2.1 to 2.6 s
  over two runs, until the content exists and can be judged, no longer until `load`; dark, slow,
  chips and warm are unchanged (0 ms) and every left-alone page ends with an empty `residue`
  (`late` showed 0 ms in one run and 1 s in another: whether the extension's first look lands
  before or after the page turns dark; the re-check after `load` of the light verdict is the
  old one). `flip` (dark when looked at, light at 2.0 s, `load` at about 3.2 s) ends themed
  again: the page was bright from 2004 ms until the theme came back at 4099 ms, **2.1 s**
  (2.2 s in the first run), which is the cost described under Consequences.
- The re-check must not count pictures as white (2026-12-10). The `lazy` case (dark page with
  chips, a `load` held back, 16 pictures laid out at `load`, each a probe cell counted white:
  +0.1 on a threshold of 0.08) **re-themed the dark page** when the re-check used the probe as
  it is. The re-check now counts a cell under a picture, video, canvas or frame as black
  (`sampleViewportBrightness(BLACK)`); backgrounds that are gradients or images still count as
  white. With that, `lazy` is left alone and `flip`, whose backgrounds turn white, still comes
  back. Not run live: a site set to Disabled or Enabled during that window (the background
  rebuilds the message from the current settings; read in `tab-manager.ts`, not exercised),
  an iframe reporting the verdict, and a flip to a light page made of pictures only (the
  re-check cannot see it).
- An unreadable cell weighs the share it covers (2026-12-11). The `icons` case of
  `tools/auto_live_check.py`: a dark page with chips and white icons and avatars of 20×20 px
  on probe cell centres (about 6% of a 1366×683 cell each), present at the first look so the
  re-check's black pictures do not hide them. A first version, 16 icons (8 `<img>`, 8
  `background-image`), was **themed a second time** by the build before this change (16 whole
  white cells, +0.1 on a threshold of 0.08). The case was then made 32 icons, 16 of each kind,
  so that either kind alone is those 16 whole cells and "left alone" shows both branches of
  the probe weighted; that version was run only on the build of the working tree (**left
  alone**), not on the old build: the claim that either kind alone would have themed the page
  rests on the count. All 11 cases ok in one run (light, header, chips, dark, warm, stream,
  lazy, icons, flip, slow, late), every left-alone page with an empty `residue`; `flip` back to
  themed 2.1 s after the page turned light, as before. Unit tests (283, six new) pin the linear-light blend (30% white on a
  dark cell about 0.30, not 0.10), the verdict for 16 icons weighted (redundant) against 16
  whole cells (kept), and the fallbacks (box empty, off the cell or NaN weighs the whole
  cell; NaN or negative share counts as the whole cell). tsc (`src` and `tests/unit`) and
  eslint clean. Not run: `npm run test:inject` and the real calendar.google.com (the
  hand-measured 0.035 above had four cells at whole white; by their share of about 30% they
  would weigh less, but the probe was not run there again).
- A page another extension inverts is read as painted (2026-12-11). Three new cases of
  `tools/auto_live_check.py`, each with `html { filter: invert(90%) hue-rotate(180deg) }` in a head
  `<style>` (there at the first look), run on a debug build of the commit before the change and on
  one of the working tree: `stylus` (white page, `color-scheme: light` meta, pictures counter-
  inverted) was **themed** before (body `rgb(24, 26, 27)`, bright through the filter) and is left
  alone after; `stylusdark` (dark page, no declaration) and `stylusdecl` (the same, declaring
  `color-scheme: dark`) were **skipped** before and are themed after. The first run also showed
  the harness counting the debug build's `data-myeyes-debug` marker as a trace of the theme, so
  every left-alone case read WRONG on a debug build (`chips` and `dark` too, untouched by this
  change); the marker is now ignored. All 14 cases ok on the working tree afterwards, `flip` back
  to themed 2.1 s after the page turned light, as before. Unit tests (345 in all, six new in
  `brightness-effect.tests.ts`): `invertColor` per channel, clamped, alpha kept, and inverting
  every layer then compositing equal to compositing then inverting; a white page under
  `invert(0.9)` is "not needed" and a dark one is not; the theme's dark colours read brighter
  through the filter, so not a drop. tsc (`src` and `tests/unit`) and eslint clean. The canvas
  was settled by headless screenshots of a page with the filter on `html` and no background, a
  background on `html`, one on `body`, and none (Firefox, `invert(0.9)`: 25 in all three, 255
  without the filter; `invert(1)`: 0). Not run: the real calendar.google.com with Stylus (the
  cases are pages that imitate its filter), Chrome, a filter on `body` only or one nested in
  the page (the per-element chain is unit-tested only through `invertColor`, the DOM walk is not).
- Two job pages Auto left white (2026-12-18; `jobs.ashbyhq.com` and `www.client-server.com`).
  The real pages, in a throwaway headless Firefox that sees `prefers-color-scheme: dark` (a copy
  of the detector with `console.info` lines): Ashby's root and body read `rgb(24, 26, 27)` with
  the theme's sheets disabled, its `transition` computed as `0.00001s` on 37 running animations,
  and the brightness log said `without theme 0.010, with 0.010: theme not needed` on a white
  page; client-server's root had `class="dark"` and `color-scheme: dark` over white variables.
  With the change both read `kept` (client-server 0.945 and 1.000, Ashby 0.963 twice, `with
  n/a`: a bright "before" keeps the theme). A first fix with `transition-duration: 0s` mended
  client-server only and left Ashby at 0.010 (the running transitions stayed), which is why
  `none`. The `declared`, `revisitdeclared`, `motion` (the reset plus a CSP that allows only a
  nonce, so the sheet of the look is shown to pass it), `motiondark`, `schemedark` and `fade`
  (a white page whose own `background-color` and `color` transition for 2 s, polled every 30 ms:
  never light after it was dark) cases of `tools/auto_live_check.py`: all 25 cases ok on the
  working tree; on a build of the commit before the change `declared`, `revisitdeclared`,
  `motion` and `fade` are **WRONG** (the white page is left white; `fade` also faded back to
  light after being dark), and the two controls `schemedark` and `motiondark` are ok. `flip`
  2068 ms as before. Unit tests (376), tsc (`src` and `tests/unit`) and eslint clean. Not run:
  Chrome; his own window (the pages were read in a headless profile, and the fix is not in
  the add-on he has installed).
- Two stale upstream entries (2026-12-19), read in background tabs of the real pages.
  `chatgpt.com/c/…`: the server's page carries `data-theme="dark"` and no `data-color-scheme`,
  which the hint waited for, so the theme stayed on a dark page and turned its header fade
  (a `currentColor` gradient) light; without the theme the probe read 0.0013 to 0.0022.
  `capcut.com/my-edit`: 0.976 on a white body, listed as always dark. Unit test in
  `tests/unit/config/config.tests.ts`, each assertion seen failing before its edit. Debug builds
  with the old and the new two files, on the public front pages in a throwaway headless Firefox
  that sees a dark system: capcut.com untouched (white body) before, themed after (0.968);
  chatgpt.com themed although dark before, left alone after. 377 unit tests, tsc (`src`) and
  eslint clean. Not run: the two signed-in pages with the built add-on, and his own window.
- Not verified: the original failure. In both views the old 16-point test also found no
  light point, so it needs another view (a chip under a sample point) or the race with the
  loading shell, and the user's stored settings could not be read. Other causes that would
  look the same: Calendar listed in `enabledFor` (detection is skipped), or a light system
  appearance with Calendar forced to dark.
