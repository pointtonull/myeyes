# 0014. Eight real sites are the base sanity check

Status: accepted (2026-12-21). A development tool; nothing shipped changes.

## Context

The live checks serve pages of our own (adr/0001, adr/0003). They catch the regression they were written for and say
nothing about whether the sites used every day are still dark. Carlos named the set: Amazon, eBay, Google Docs and
Sheets, Hacker News, BBC News, Goodreads and arXiv.

## Decision

`tools/sites_live_check.py` (`just myeyes test-firefox-sites` in the parent workspace) opens those eight in one
throwaway headless Firefox with the debug build, dark colour scheme and reduced motion.

- **The pages:** an Amazon and an eBay search for "kettle" (UK), Google's public sample document and spreadsheet, the
  Hacker News and BBC News front pages, one Goodreads book and one arXiv abstract. No login, no personal data.
- **The verdict:** a site fails when more than 10% of a 1366x683 screen is brighter than grey 170, at the top or one
  screen further down. Pixels decide, not whether the theme says it ran: a site that is dark by itself passes.
- **Named elements (2026-12-22):** a site may also name elements (`ELEMENTS` in the tool: a label and a selector,
  today eBay's All Categories box, `#gh-cat`). The probe reports each one's rectangle in both shots; the check crops
  it from the screenshot and judges its own pixels: a site fails when more than half of a named element is brighter
  than grey 170. A dark box has only its text that bright, a light one is nearly all of it. An element not on the
  screen in either shot is Not judged (changed markup), and a failure outranks it. The element's share is printed
  on the site's line even when it passes.
- **Not judged** is its own verdict (exit 2): a bot wall or changed markup is neither a pass nor a fail.
- The report's style list (adr/0013: still light, hard to read) is printed for a person to read and fails nothing.
  A contrast threshold would need its own evidence.
- Pinned cookie banners are hidden before each shot: they cover a third of the page and are themed like any other box.
- The released MyEyes! is kept out of the profile (its download hosts are blocked) and the run stops unless the only
  MyEyes! in the browser is the build under test.
- The probe runs from the background page of a temporary copy of the build, with the `management` permission added to
  that copy only. The build itself is not touched.

## Alternatives

- Saved copies of the pages: repeatable offline, but they stop being the sites, and the breakage that matters is in
  what the sites change.
- Comparing screenshots with stored ones: these pages change on every visit.

## Consequences

- It needs the network and the sites' tolerance of a headless browser, so it is run by hand and is not part of `test`.
- Logged-out views only. A signed-in Google document or an account page can look and break differently.
- The sample document has one line of text, so Docs is checked for its frame more than for its content.
- Docs and Sheets scroll inside the page, not the window, so their second shot is the same view.
- 10% lets a single product photo left white pass (seen on Amazon, 2026-12-21, with 5% bright; the cause is fixed in
  adr/0016, the check would still pass the next one). A photo missed shows as a large `<img>` with no
  `data-myeyes-image` in the page.
- The same 10% lets any small box pass, so what a person has seen go wrong is named, one element at a time. The check
  catches the named ones only: a new light box nobody named still passes under a dark screen.

## Evidence

2026-12-21, debug build of commit 3ea69e6f5:

| Site | With MyEyes! (top, below) | Content scripts removed (top, below) |
|---|---|---|
| Amazon | 5%, 2% | 79%, 92% |
| eBay | 2%, 2% | 93%, 93% |
| Google Docs | 0%, 0% | 99%, 99% |
| Google Sheets | 2%, 2% | 96%, 96% |
| Hacker News | 2%, 2% | 93%, 96% |
| BBC News | 7%, 6% | 53%, 77% |
| Goodreads | 3%, 6% | 81%, 69% |
| arXiv | 4%, 1% | 86%, 97% |

Through the recipe on the working tree (449f139c4 and uncommitted popup work), the same day: 8 of 8 ok, the same
figures.

2026-12-22, eBay's All Categories box (a `SELECT`, 160x39 at 929,51 in the 1366x683 viewport), the same rectangle in
two shots (the first is kept as `tests/tools/fixtures/ebay-top-light-box.png`):

| eBay shot | Whole screen light | The box's own pixels light | Verdict |
|---|---|---|---|
| Before the box was darkened | 2% | 97% (greys up to 240) | ok, the defect passed |
| After (debug build, live run) | 2% | 0% (lightest grey 156) | ok, box 0% |

The 0.5 limit sits between the two. The fixture shot now fails under the named-element rule (its "Postage to"
postcode, which eBay guessed from the IP address, is painted over). End to end, a copy of the debug build without the
box's `IGNORE IMAGE ANALYSIS .gh-search-categories$` entry gave `FAIL ebay bright: top 2% below 2%, All Categories box
97%`, from the rectangle the probe itself measured; the build with the entry gave `ok`, box 0%.

2026-12-22, why BBC News read 14% and 7% (and 12% below in another run) against 7%, 6% on 21 December, on the same
build: the bright pixels are the page's own photographs, and the theme is not failing. Three runs within the hour gave
14% and 7% each time (the shots differ in a few pixels, the shares do not); in two of them each large `<img>`'s box was
cut out of the shot:

| BBC News, 1366x683 | Top | Below |
|---|---|---|
| Above grey 170, whole screen | 14% | 7% |
| Of that, outside every image (text, logo, menus) | 3.1% | 2.7% |
| Of that, in the lead mugshot collage (light grey studio backdrops, 190-239; 49% of its box) | 7.0% | |
| Of that, in the six other photo tiles | 3.4% | |
| Of that, in the seven video-playlist thumbnails (one sunset thumbnail alone is 2.1%) | | 4.4% |

- MyEyes! did not touch those pixels: the share of each image's own file above grey 170, scaled to its box, equals the
  shot's (collage 49% and 49%, the six other tiles of the top view within 1 point; 15.0% of the screen both ways over
  the two views). The thumbnails below are clipped by the viewport and the carousel's arrows, so they match only
  approximately (one is 0% in its file and 9% in the shot).
- None of the 14 large images has a `data-myeyes-image`, and the triage stylesheet is in the page. No attribute is
  `none`, or an image not analysed (cap of 300 URLs a page, the page has about 130 `<img>` in its HTML; a failed load
  or analysis ends as `none` too). A port of the rules on the 14 files gives `none` for every one, so the outcome is
  the same either way.
- `none` is what the rules say. The collage has near white 0.03 (cut 0.3), mean luminance 0.38 (cut 0.45) and ring
  0.10 (cut 0.5): a light grey backdrop is not near white (Y > 0.8, about grey 231), the case adr/0016 leaves alone.
  The nearest to a cut are the collage's mean (0.07 under) and a sunrise tile at near white 0.21 (0.09 under); the
  highest ring is 0.29.
- The figure follows the day's stories (7.5% and 6.0% at 01:22 on 21 December, 14% and 7% on 22 December), and the
  10% limit sits inside that spread for a page made of photographs. The 12% below was not reproduced: a run is a
  snapshot of the front page of that hour. It cannot be adr/0016: that rule only turns a `none` into the darker
  `glare`, so it cannot add brightness, and none of these images reaches its ring cut.
- Whether a pixel count can judge a page of photographs is the open question: it cannot tell a white slab from a
  photograph that happens to have a pale sky or backdrop. Until that is settled the check exits 1 on BBC News
  without a defect.

## Revisit when

- A defect reaches Carlos on one of these sites while the check passes: tighten what that site is judged by. (Fired
  2026-12-22 by eBay's All Categories box, light at 97% under a screen 2% bright: a named element is now judged by its
  own pixels. Add the next one to `ELEMENTS` when it shows.)
- A site is NOT JUDGED run after run.
