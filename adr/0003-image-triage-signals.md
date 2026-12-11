# 0003. Image triage: two signals tuned on a measured corpus, and a larger sample that did not help

Status: accepted (2026-12-11)

## Context

`triageImage` (`src/utils/image-triage.ts`) decides, from a 64 px sample of an `<img>`, whether
to invert it, dim it hard (glare), dim it, or leave it. Two cases went wrong:

1. **A lossless product shot on pure `#fff` was inverted** (a bottles shot, PNG). JPEG and lossy
   WebP were fine: the JPEG rule and JPEG noise keep them out of the diagram rule. A lossless
   product shot has no noise, so its palette (`paletteTop8`) and its flatness (equal neighbours,
   `flatness`) both read as "a graphic": it passed `isFlatGraphic` and got inverted, which turns a
   photo into a negative.
2. **Dark lettering on transparency, rendered at 48 px or more, was not inverted** (Gmail's
   lockup, 218×80): antialiased text scores 0.41-0.46 on `flatness`, under the 0.6 that
   `isFlatGraphic` asks, so a big one went the way of a dark product cut-out ("a photo: leave
   it") and vanished into the dark page. Under 48 px it was already inverted unconditionally.

The first idea for 2 was a larger sample (more pixels, so a flatter-looking stroke). That is
measured below, and it does not work.

## Measurements

A corpus of 101 real images, fetched into a scratch directory (never committed: they are other
people's files): 33 graphics (charts, plots, formulas, documents, logos on white and on
transparency), 16 wordmarks, 12 dark cut-outs on transparency (phones, cameras,
laptops, earbuds), 38 product shots on white (12 JPEG/lossy WebP from Amazon and eBay, 26
lossless: 14 Commons/System76 images and 12 PNG re-encodings of the lossy ones) and 2 photos.
Each image was drawn the way `src/inject/image-triage.ts` does (canvas `drawImage`, smoothing off)
in a throwaway headless Firefox 162 profile, at sample sides 48, 56, 64, 72, 80, 96, 128, 192 and
at areas 4096, 8192 and 16384 pixels; the real `imageStats` ran on each sample, and the raw
pixels were kept for offline analysis. Verdicts are of the real rules, over the five sides 48-80
(the "jitter" a different image shape would give).

### A larger sample (task: sample larger than 64 px)

| Gmail lockup | side 64 | 128 | 192 | area 16384 |
|---|---|---|---|---|
| `flatness` | 0.46 | 0.49 | 0.51 | 0.54 |
| `paletteTop8` | 0.77 | | | 0.73 |

It creeps toward 0.6 and never reaches it, and `paletteTop8` falls. A larger sample is also
**worse for the other task**: lossless product shots get flatter with a larger shared sample
(`derived-amz2` 0.48 → 0.65, `derived-amz5` 0.46 → 0.64, `thelio-mega` 0.45 → 0.62 at side
192), so the flatness test would invert more products. `SAMPLE_SIDE` stays 64.

### Dark art on transparency: flatness alone separates it, with a cut at 0.35

Images that enter the dark-art branch (`transparent >= 0.3` and dark): per-image `flatness` over
sample sides 48-192.

| group | n | flatness |
|---|---|---|
| dark cut-outs (shaded: phones, cameras, laptops, earbuds) | 9 | at most 0.28 |
| Gmail lockup (antialiased lettering) | 1 | 0.41-0.46 (sides 48-80) |
| other line art on transparency (10 wordmarks, 10 formulas, icons and plots) | 20 | 0.60-1.0 (the thinnest: a wordmark 0.60-0.73, Plug.dj 0.63-0.77; the rest 0.8 or more) |

`paletteTop8` does not separate them (dark shading falls in the same 4-bit buckets as dark
lettering), so the rule is `flatness >= 0.35` on this branch, in place of `isFlatGraphic`. The
margin is 0.07 below and 0.06 above. `isFlatGraphic` is unchanged: `dynamic-theme/image.ts` (a
32 px sample of CSS background images) uses it too, and that path is not covered here (see
Consequences).

### Diagram rule on white: the exact-colour share

Of everything that passes the old diagram rule over those sizes, the only product shot is the
bottles (`8_bottles_33_white_background`). Candidate stats were swept (bucketed top-K shares at
4, 5, 6 and 8 bits, "flat" and neighbour-flat shares, soft edges, colour count): none separated it
with a visible margin except one, the share of opaque pixels in the **64 most common exact
(8 bits per channel) colours**:

| group | `exactTop64` at side 64 |
|---|---|
| bottles on pure white | 0.81 (at most 0.83 over sides 48-80) |
| charts, documents, formulas, logos on white | 0.88-1.0, except a busy Wikipedia table at 0.82 |

A chart is a few dozen exact colours; a shaded product has hundreds of lighting shades even when
the 4-bit palette folds them together. The rule is `exactTop64 >= 0.86`, the middle of the
0.83-0.88 plateau.

Verdict changes of the final rules against the old ones, over 101 images × 5 sample sides: the
Gmail lockup now inverts at every size, the bottles stop being inverted (glare, a dim), and the
Wikipedia table becomes glare instead of inverted. Nothing else moves: no product, photo or
cut-out inverts at any of the five sides, and all 10 wordmarks that enter the branch invert.
(Six more wordmarks never enter it. One, an opaque logo on white (Simon & Schuster), is inverted
by the diagram rule. The other five stay as they were: grey lettering under the 0.35 dark share
(SealGate), lettering with white parts (Brooklyn, Clarion), and two with too little
transparency for the 0.3 cut (Collie 0.27, Giant 0). That is a limit of the branch's entry
test, not of this change.)

### Cost

`exactTop64` sorts one packed `Int32Array` of the sample's exact colours. Warm mean of 29 calls
per sample, Firefox 162, microsecond timers in a throwaway profile, over the 101 samples:
`imageStats` median 69-72 µs → 147-152 µs at 64 px (p90 131-135 → 228-258 µs) and 279-297 →
532-575 µs at 128 px; the browser's own `drawImage` + `getImageData` is about 140 µs at 64 px. So
about 80 µs more per image: 24 ms at the 300-image cap. Node (V8) shows the same shape, 71 → 203
µs. The table in ADR 0002 is single cold calls, so the two sets are not comparable number by
number.

### Live check

`tools/triage_live_check.py` (a throwaway headless Firefox with a debug build, the image fetched
cross-origin like on a site): Gmail lockup rendered 218×80 `invert` (the previous commit's build:
`none`); the bottles `glare` (previous: `invert`); StatCounter's flat PNG chart `invert`; a
BlackBerry cut-out left alone.

## Decision

- Dark art on transparency of 48 px or more is inverted when `flatness >= 0.35`
  (`MIN_LINE_ART_FLATNESS`), not when it passes `isFlatGraphic`.
- The diagram rule also needs `exactTop64 >= 0.86` (`MIN_DIAGRAM_EXACT_TOP64`). `triageImage`
  takes it as an option (`minExactTop64`); `glare-fixer` passes 0, because its stats come from a
  full-resolution crop of a screenshot, where the threshold (calibrated on 64 px samples) means
  something else, and its caller wants the old flatness-only answer.
- The sample stays at 64 px.

## Consequences

- A busy chart (the Wikipedia table, 0.82) is dimmed hard instead of inverted: a bright
  rectangle in a dark page that is at 60% brightness, where it was a clean dark chart. This is
  the visible price, and it was chosen over the product shot being turned into a negative.
- The numbers have small samples: one failing product shot, nine dark cut-outs, one antialiased
  lockup. The margins (0.05 and 0.06-0.07) are real but not wide. Another lockup in thinner
  lettering would fall under 0.35 and be left alone; another lossless product shot on white with
  few shades would pass 0.86.
- A near-white lossless product (white mugs on white, `exactTop64` 0.9-1.0) is kept out by
  `flatness` at 64 px (0.46), not by this gate; at a sample side of 128 or more its flatness rises
  past 0.6 and it would be inverted. This is one more reason to keep the sample at 64.
- `imageStats` costs about 80 µs more per image (ADR 0002's rewrite saved far more).
- **Only `<img>` triage is fixed.** The CSS background path (`dynamic-theme/image.ts`) inverts a
  light, non-transparent image when `isConfidentGraphic` says so (`isFlatGraphic` of a 32 px
  sample, and not a JPEG), so a lossless product shot used as a `background-image` can still be
  inverted there. A gate cannot be copied over: 32 px is 1024 pixels, so the 0.86 cut, calibrated
  on 64 px samples, means something else. It needs its own measurement (a TODO task).
  That path also pays the new sort on its 32 px sample now (about 20 µs) although it needs
  only the flatness; not worth a second function yet.

## Revisit when

- A real page shows a lossless product shot inverted, a chart dimmed that should be inverted,
  or a lockup left dark on dark: add it to the corpus and re-cut the two thresholds (the rows of
  "triage of real images" in `tests/unit/utils/image-triage.tests.ts` hold the stats of the
  cases that decided them).
- A rule that needs full-resolution pixels (`glare-fixer` already has them): then the exact-colour
  share should be measured at that size, not borrowed from the 64 px calibration.
- A model on the image (ADR 0001's local-AI notes) is on the table: pixels decide, models advise.

## Evidence

- `tests/unit/utils/image-triage.tests.ts`: "triage of real images" (22 rows of real stats and
  the Gmail lockup), the `exactTop64` and gate tests, and the equivalence tests against an
  independent `Map`-based reference.
- The corpus method above. The measuring scripts (fetch, measure, verdicts, old against new)
  are scratch tools, not in the repo yet: a TODO task keeps them and the list of sources.
- `tools/triage_live_check.py`, run against `build/debug/firefox` built from this commit and from
  the one before it.
