# 0005. Dim strengths, revealing pending images, inline-style background photos, SVG images

Status: accepted (2026-12-11)

Four related changes to image handling under the dynamic theme (ADR 0003 decides *which* images
are dimmed; this one decides how dark, what is revealed, and two kinds of image that were missed).

## Context

- `dim` was `brightness(75%)` and `glare` `brightness(60%)`. White at 60% is a mid-grey slab
  (#999) on a #181a1b page, which still hurts.
- A large image is dimmed while it is analysed (`pending`), but some never get a verdict (seen on
  IKEA, stuck at 60%), and only `dim` and `glare` were revealed on hover and Tab.
- Upstream skips every inline-style `background-image: url(...)` except on `<html>` and `<body>`
  (performance, async complexity), so a photo set that way is shown at full brightness.
- A cross-origin SVG `<img>` is fetched through the background as an SVG blob, which
  `createImageBitmap` refuses, so analysis returned early and a dark SVG logo on transparency
  stayed dark on the dark page.

## Decision

1. **Strengths** (`src/utils/image-triage.ts`): `glare` 40%, `dim` 60%, `pending` 40%, and the dark
   overlay of CSS backgrounds derived from the glare value (`OVERLAY_SHADOW`, alpha 0.6 equals
   `brightness(40%)`). Measured in Firefox, `brightness()` scales the sRGB channels linearly:
   white at 60% is #999 (6.1:1 against the page), at 40% #666 (3.04:1, WCAG's floor for a graphic
   that must still be told from the page: dark enough to rest the eyes, not so dark it vanishes).
   `dim` is one step lighter than `glare`: it is for photos that are bright but not mostly white.
   `pending` is as dark as the darkest verdict, so the first paint is never brighter than the final.
2. **Pending images are revealed** like `dim` and `glare` (hover after 350 ms, `:focus-visible`).
   An image that never leaves `pending` can still be looked at. Why it never leaves is a separate
   problem and a separate task (see Consequences).
3. **Inline-style background photos** (`inline-style.ts`): analysed like a stylesheet one; when the
   image is a light photo the element gets `data-myeyes-overlay`, which the inline sheet styles with
   the same overlay as a stylesheet rule and `hover-reveal` reveals. A rule has a selector to
   overlay, an inline style has only its element, hence the attribute. Only the `overlay` verdict
   is acted on: nothing else of the image is rewritten, so the cost is one cached analysis per
   distinct image. `<html>` and `<body>` keep upstream's path (hidden, no element to mark: a shadow
   would not reach the canvas). The mark is removed when the style no longer has a background
   photo or its verdict is not `overlay`, and when the theme is turned off; a verdict that comes
   back after the style changed again is dropped.
4. **SVG `<img>`** (`inject/image-triage.ts`): an SVG is loaded as an image from its data URL
   (with `crossOrigin = 'anonymous'`: without it Firefox taints the canvas and `getImageData`
   throws `SecurityError`), given the size of its viewBox when it has none (`sizeSVG`), drawn
   at 256 px and then sampled down to 64 with nearest-neighbour, like every other image. Drawn
   straight at 64 px a vector is antialiased at the final size, which would lower `flatness`
   against the calibration of ADR 0003 (`MIN_LINE_ART_FLATNESS` 0.35).

## Consequences

- A product tile built with `style="background-image:url(...)"` is dark until hovered, like one
  built with a stylesheet rule. A page that sets thousands of distinct inline backgrounds costs
  one analysis per distinct image URL.
- `inline-style.ts` now differs from upstream in `overrideValue` (two optional parameters) and
  the background-image skip; `modify-css.ts` takes an optional element filter. Both are small,
  but they are the places to re-check when rebasing on upstream.
- Same-origin SVG `<img>`s are sampled differently too (drawn at 256 px first, not straight at
  64 px). The 101-image corpus of ADR 0003 holds only PNG renders of SVGs
  (`…svg/250px-….svg.png`), no SVG document, so no corpus verdict moves and none of it
  calibrates the SVG path: that rests on the live checks below (two real marks, synthetic logos).
- Known when this was written and not fixed here: `consider()` marks a large image `pending` on
  the call made before it has loaded; if `MAX_IMAGES_PER_PAGE` is reached by the time its `load`
  fires, the cap check returned early and the mark stayed; a load that fails never fires `load`
  (only `load` was listened for), so that mark stayed too; and a `bgFetch` has no timeout, so a
  lost background answer held one of the two analysis slots for good and the images queued behind
  it stayed `pending`. Revealing is the safety net, not the cure.
- **Fixed 2026-12-13** (`inject/image-triage.ts`; all three reproduced first, see Evidence):
  an image over the cap has its `pending` mark removed (it gets no verdict); a capturing `error`
  listener removes the mark of a load that failed; `analyse()` gives `samplePixels` 20 s
  (`ANALYSIS_TIMEOUT_MS`, `withTimeout` in `utils/timeout.ts`) and a timeout takes the path of
  any other failure: verdict `none` for that URL, slot freed. The 20 s is a guess, not a
  measurement: the background's own fetch has no timeout, so this is the only bound, and it is
  meant to be well over what a photo takes on a slow link. Cost: a lost answer leaves that one
  image untreated (bright) instead of dimmed, as any failed fetch already did.
- Still open, by design: an image whose own request never answers stays `pending` (it is still
  loading, it may yet paint); hover and Tab reveal it.
- Verified in headless Firefox only; Chrome is untested (in particular `crossOrigin = 'anonymous'`
  on a data-URL SVG).
- **Fixed 2026-12-15, lazy-loaded tiles** (`inline-style.ts`; reproduced first, see Evidence): a tile
  that a lazy loader first paints with a placeholder (an inline `background-image` on a near-white
  graphic, cross-origin on the page where it was seen) and then swaps for the photo was analysed once
  per URL, and each answer was written when it arrived. The placeholder's answer (a replacement
  image: a solid colour or a filtered copy) could arrive after the photo's and be written over it,
  pinning the placeholder in place of the photo for good: the image looked hidden, and only on the
  tiles where the placeholder was the slower to answer, hence "some". Upstream never hit it because
  it does not analyse inline backgrounds. `overrideValue` takes a third optional parameter,
  `isCurrent`, and `setAsyncValue` writes nothing once it is false. `overrideBackgroundPhoto` passes
  the same per-element call counter that already guarded the overlay mark, so an answer for a
  background that was replaced, or removed, is dropped. `<html>` and `<body>` keep upstream's path.
- **Fixed 2026-12-16, two more causes of the same symptom** (`inline-style.ts`), found on a real
  lazy-loading card page where the guard above was not enough (the first screen's tiles, 7, 6 and 7 of 9
  on the three loads measured, kept the placeholder's solid replacement over their photos in the released
  0.1.4):
  - *Swap never handled.* Upstream's attribute observer wrapped its handler in `throttle`, which keeps
    only the arguments of the last call in a frame. When several mutation batches arrive in one frame
    (a loader restyling other elements around the swap), a tile's style change delivered in an earlier
    batch was dropped. The elements are now queued in a set and the throttled function takes whatever
    is queued (capped at 1000, oldest dropped first: a tab never shown has no frames to take them).
  - *Swap skipped as cached.* `setAsyncValue` stamps `inlineStyleCache` with the element's style when
    an answer is written. When the placeholder's answer arrived after the page had swapped the
    background but before the theme handled that change (the handler waits for the next frame), the
    stamp already held the photo's style, so the swap was then skipped as "unchanged" and the photo was
    never analysed. `isCurrent` now also requires the element's background to still be the value the
    answer is for, so that answer is dropped before it writes or stamps anything. Traced on the page:
    `swap seen` → `placeholder answer written` → `swap handled: cache hit, no analysis`.
- **Fixed 2026-12-15, hover on a `pointer-events: none` tile** (`inject/hover-reveal.ts`; reproduced
  first, see Evidence): such a tile inside a link is never the pointer's target, and `hover-reveal`
  only walked up from the target, so hover did not reveal its overlay (Tab did, by searching inside
  the focused element). Now a `pointerover` also searches inside the element the pointer hit for
  dimmed images and overlaid elements whose computed `pointer-events` is `none` (at most 20, none
  inside a page-sized host or `<body>`), and the one with the smallest box that contains the
  pointer wins over what the walk-up finds. A `pointermove` listener (it does nothing unless that
  search found some) re-checks the position, because the pointer can enter the link beside the tile
  (a caption) and cross onto it, or off it, with no new `pointerover`. `elementsFromPoint` is no help:
  hit-testing skips `pointer-events: none` too.
- Known, not fixed here: a `pointer-events: none` tile that is a sibling of the element the pointer
  hits (an overlay laid over a link, not inside it) is not found, and neither is one inside a
  page-sized host. No site has shown either yet.

## Revisit when

- Carlos finds 40% too dark for photos he wants to look at (hover reveals them, but if he reaches
  for it constantly the strength is wrong), or 60% still glaring for ordinary bright photos.
- A site needs inline `<html>`/`<body>` photos overlaid too (they are hidden today).
- Upstream starts analysing inline backgrounds itself: drop the MyEyes! part of `inline-style.ts`.

## Evidence

Checked in a throwaway headless Firefox with `tools/triage_live_check.py` (debug build):

- strengths: a bright photo gets `brightness(0.6)`, a mostly-white product shot `brightness(0.4)`,
  an image that never finishes loading `brightness(0.4)`;
- pending reveal: `--hang --reveal`: `filter` goes `brightness(0.4)` → `none` after the intent delay
  (hover) and on `:focus-visible` (Tab), and back when the pointer or focus leaves;
- inline photo: `--inline-background --reveal --expect overlay` (box-shadow `rgba(0,0,0,.6)`
  inset, lifted on hover and Tab); `--restyle` removes the mark; a coloured badge gets none; the
  `background:` shorthand works too (the browser hands the longhands to the theme);
- SVG: cross-origin dark SVG logos are inverted, both a viewBox-only one (GitHub's simple-icons
  mark, at 40 px and 96 px) and a sized one (Octicons mark, flatness 0.94); a local viewBox-less
  logo and thin line art (flatness 0.42 against the 0.35 cut) are inverted too; a coloured badge
  is left alone. Before the change a fetched SVG always stayed `none`.

Unit tests: `tests/unit/utils/image-triage.tests.ts` (constants, reveal rules, `isSVG`, `sizeSVG`).

Stuck `pending` marks (2026-12-13), same throwaway headless Firefox, a 240x120 light image, each run
on the build before the fix (verdict stays `pending`, `brightness(0.4)`) and after (no mark, no filter):

- failed load: `--delay 2 --fail --settle 6`: the server answers 404 after 2 s, so the image has
  failed (`complete`, 0x0) when the check reads it;
- cap: `--delay 8 --fillers 310 --settle 12`: 310 tiny distinct images use the 300 up, the subject
  loads at 8 s and is `complete` (240x120) yet `pending`;
- lost background answer: `--cross-origin --lose-fetch --settle 30`: the server answers the page's
  own request and never the background's. The refusal of a local host (`shouldIgnoreCors`) was
  lifted in a COPY of the build (`return false;` as its first line), so `http://localhost:PORT` can
  stand in for a cross-origin image; the same copy with a server that answers both gives the
  normal `invert` verdict, so the background path is the one exercised;
- unchanged: `--hang --reveal --expect pending` (an image still loading stays `pending`, revealed
  on hover and Tab) and the control image, `invert`, in every run.

Unit test of the timeout: `tests/unit/utils/timeout.tests.ts`.

Lazy-loaded tiles (2026-12-15), same throwaway headless Firefox, a light 330x257 JPEG as the photo and
a near-white gradient SVG with a faint icon as the placeholder (shaped like the one a real lazy-loading
site serves), `--lazy-swap 1500 --settle 8`:

- `--placeholder-delay 3` (the placeholder's answer comes last): before the fix the tile ends with
  `--darkreader-inline-bgimage` set to a `data:image/svg+xml` URL (a copy of the placeholder) and
  the photo is gone; after it, the photo's URL is painted under the overlay (`overlay`). The check now
  exits 1 on the first and 0 on the second (the same bundle with the guard replaced by `if (false)`
  fails it);
- `--placeholder-delay 0` (the placeholder answers first): the photo is painted, before and after;
- unchanged: `--inline-background --expect overlay` on the same photo, and the control, `invert`.

The two causes added on 2026-12-16, same harness plus the real page (a feed of 45 lazy tiles, 9 on the
first screen, loaded in Firefox with the debug build as a temporary add-on, reloaded 25 times per build,
a tile counts as stuck when its photo is painted but the replacement variable still holds the placeholder's
solid colour):

- swap never handled: `--lazy-swap 1500 --swap-batches --expect overlay` (the swap is one of three style
  changes of a frame, each its own mutation batch): the build with only the placeholder guard exits 1 and
  paints the placeholder's replacement; with the queue it exits 0 and paints the photo under the overlay.
  The plain `--lazy-swap 1500` passes on both;
- swap skipped as cached has no deterministic harness case (the window is the few milliseconds between the
  swap and the next frame), so it is measured on the page: with the queue but without the `isCurrent`
  background check, **5 of 25 reloads were stuck, 8 tiles each, all with the same trace** (swap seen,
  placeholder answer written, swap handled as a cache hit, no second analysis); with the check, **0 of
  25**, then 0 of 25 again on the final build without trace lines, and after scrolling all 45 tiles in,
  0 stuck. The released 0.1.4 had 7, 6 and 7 of 9 first-screen tiles stuck on the three loads measured
  (two reloads and a tab left open); the build with only the placeholder guard, 8 of 9 on its one load;
- unchanged with the final bundle: `--inline-background --expect overlay`, `--lazy-swap 1500 --expect overlay`,
  `--lazy-swap 1500 --placeholder-delay 3 --expect overlay` and `--inline-background --restyle`.

Hover on a `pointer-events: none` tile (2026-12-15), same harness, a light 330x257 JPEG, `--lazy-swap 1500
--settle 8 --reveal --expect overlay`. The tile sits in a link with a caption under it, and the harness
now gives its pointer events the coordinates a real pointer has (the geometry decides) and, for this
case, walks the pointer in over the caption, onto the tile and back (`besideTile`, `movedOnTile`,
`movedOffTile`):

- before the fix: exit 1, `hover: revealed=False, wanted True; movedOnTile: revealed=False, wanted
  True`; Tab (`focus`) revealed it, as always;
- after: exit 0, hidden before the intent delay, revealed on hover and after moving onto the tile,
  hidden after leaving, after moving back onto the caption and after blur, revealed on Tab;
- unchanged, all exit 0 with the same step table: `--hang --reveal --expect pending`,
  `--inline-background --reveal --expect overlay`, `--background --reveal --expect overlay`, a plain
  dimmed `<img>` with `--reveal`, and `--lazy-swap 1500 --placeholder-delay 3 --reveal --expect overlay`.
