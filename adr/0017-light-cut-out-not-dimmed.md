# 0017. A pale object cut out on transparency is judged by the light its whole box paints

Status: accepted (2026-12-22). Changes the "bright" rule of the triage of `adr/0003-image-triage-signals.md`
and its strengths (`adr/0005-dim-strengths-pending-reveal-inline-photos-svg.md`).

## Context

Image triage dims a photo to 60% when its mean luminance is 0.45 or more ("bright", reason `bright`).
`imageStats` takes that mean over the opaque pixels only. For a photo that is the whole box. For an object cut
out on transparency it is not: the rest of the box is the page showing through.

On nicklevesque.com (0.1.7, 2026-12-22) the three matches of the hero are PNG cut-outs of the same pale wood.
The top match (204×348) was shown at 60%, the matchbox (608×481) at 60% and the burnt match (308×265) at 100%,
because its mean is 0.384. Two sticks of the same material sat at different greys, and the dimmed one looked muted
against the page.

## Decision

- The "bright" cut stays 0.45 (`MIN_BRIGHT_MEAN`) and is applied to `meanY × opaque`: the mean luminance
  over the whole box, which is what an image paints on the page. A photo (`opaque` 1) is judged as before.
- An image that is bright over its opaque pixels and under the cut over its box returns `none`, reason
  `light-cut-out`, straight away. It does not fall on to the white-backdrop rule of adr/0016: that rule is for a dark
  subject on a white sheet, and the opaque pixels of a cut-out's ring say nothing about a backdrop.
- Only the `dim` tier changes. `glare` (near white ≥ 0.3, to 40%) is not touched: a white cut-out stays dimmed
  hard, whatever share of its box it fills.

## Evidence

The three matches, fetched from the page and run through the repo's own `imageStats` and `triageImage` on a
64-pixel nearest-neighbour sample (PNG, Pillow for the sample; the browser's resampling would differ a little):

| Image | Opaque | Mean over opaque pixels | Mean over the box | Before | After |
|---|---|---|---|---|---|
| top match | 0.101 | 0.620 | 0.062 | `dim` | `none` |
| matchbox | 0.472 | 0.453 | 0.214 | `dim` | `none` |
| burnt match | 0.099 | 0.384 | 0.038 | `none` | `none` |

How bright the top match really is, against the brightest thing MyEyes! leaves on the page, the headline text
(232, 230, 227, luminance 0.79): at 100% the stick's mean is 0.61 and 8% of its pixels are brighter than the text;
at 60% its mean is 0.20, about four times dimmer than the text beside it. The matchbox at 100% has 11% of its
pixels above the text.

The corpus of adr/0003 (101 images, `tools/triage_corpus`, measured in headless Firefox over sides 48-80, 505
samples; `verdicts.py`: 0 violations, its port agreeing with the real `triageImage` on 505 of 505): of the images
that were `dim`, two change, both graphics on transparency.

| Image | Opaque | Mean over opaque pixels | Mean over the box | Sides that change |
|---|---|---|---|---|
| Auswanderung-aus-deutschland.svg.png (a thin pale chart) | 0.06-0.10 | 0.49-0.54 | 0.03-0.06 | 56 and 64 (the others were `none`) |
| wikipedia.png (the Wikipedia globe) | 0.75 | 0.58-0.59 | 0.435-0.438 | all five |

No photo or product shot in the corpus changes, and no dark cut-out. An image with `opaque` 1 has a box mean equal
to its mean, so it keeps its verdict. The images with transparency and a mean of 0.45 or more are mostly `glare` already (a lossless packshot at
box 0.46, a masthead at 0.12-0.31 with near white 0.32-0.52) and the rule never reaches them.

## Corpus class (added 2026-12-22)

The corpus now has the class `light-cutout` (`tools/triage_corpus`, 17 pale objects on transparency: the three nicklevesque.com
pieces above and 14 Wikimedia Commons PNGs, from eggs, cheese and a salad to coins and a console; 118 images in all). Measured
in headless Firefox over sides 48-80, 590 samples; `verdicts.py`: 0 violations, its port agreeing with the real `triageImage` on
590 of 590, and no member inverts. `light_cutout.py RUN.json` prints the table below and the per-cut counts.

| Image | Opaque | Mean over opaque pixels | Mean over the box | Verdict at every side 48-80 |
|---|---|---|---|---|
| top match | 0.10 | 0.60-0.61 | 0.06 | `none/light-cut-out` |
| 1915-S coin | 0.70 | 0.46-0.47 | 0.32 | `none/light-cut-out` |
| Ensalada rusa | 0.61 | 0.54 | 0.33 | `none/light-cut-out` |
| Mustaleima | 0.56 | 0.63 | 0.35 | `none/light-cut-out` |
| Chicken_egg | 0.77 | 0.51 | 0.39 | `none/light-cut-out` |
| wikipedia.png (graphic, for scale) | 0.75 | 0.58-0.59 | 0.44 | `none/light-cut-out` |

What the data say, and what they do not:

- **The 0.45 cut is not contradicted, and not tested on its upper side.** 5 of the 17 reach the bright test (mean over the
  opaque pixels of 0.45 or more) and all 5 land under the cut, `none`. The closest is Chicken_egg at 0.39, 0.06 under it;
  the globe is still the closest of all (0.437). The other 12 have a mean under 0.45 and are `none/ok` before the cut is
  reached (the brightest, at 0.43, is the NIH egg).
- **No cut-out member reaches 0.45 over its box**, so the `dim` side of the cut still has no pale object on transparency:
  the evidence that something should be dimmed is the one opaque warming-stripes graphic and the pre-0.1.7 behaviour.
  Every cut from 0.45 to 0.60 gives the same result on `graphic` and `light-cutout`; a cut under 0.435 would dim the globe,
  one at or under 0.39 would dim an egg. The cut can be moved up for free on this data and nothing says it should; re-cutting
  is left to a find of a pale cut-out that fills its box (a mean of 0.65 or more over 0.7 or more of the box, away from near
  white). Commons searches for it ("cheese", "croissant", "toast", "pear", "lemon", "cupcake" with "transparent
  background", 29 candidates screened by their box mean, on top of the 67 of the first pass) found none; "banana"
  failed twice (the search was too busy) and nothing else was tried.
- **The matchbox sits on the cut, and is `none` on both sides of it.** The Firefox sample gives it 0.446-0.450 (the 0.453
  above was a Pillow sample), box 0.21. Over 0.45 it would be `none/light-cut-out`; under it, it fell to the dark tail of
  `triageImage`, which had no `transparent < MAX_BACKDROP_TRANSPARENT` guard, so one pixel of white ring made it
  `glare/white-backdrop` at sides 72 and 128 and at an area of 4096. adr/0018's amendment of 2026-12-23 put the same guard
  on the tail: the matchbox is `none/ok` at all 11 sample policies (the run of 2026-12-25), whatever its ring.
- One member (the Xbox Series S, black and white) enters the dark-art branch (`dark` 0.38, no near white) and stays out by
  its flatness (0.04-0.09, cut 0.35), as the dark cut-outs do.

## Alternatives

- Keep dimming it (what 0.1.7 does): the stick lands four times under the text. ADR 0005 chose 60% to stop a
  mid-grey slab, which is an argument about area, and a thin stick has almost no area.
- Dim a cut-out less than a photo (an 80% tier): one more strength to explain and a new cut between "less" and
  "none", on a corpus with no cut-out of this kind. The box mean separates them with one number that exists already.
- Exempt anything transparent: a big pale cut-out that fills its box (0.6 over 0.9 of the box) is still a bright thing
  on a dark page, and the box mean keeps it at `dim`.
- A cut under 0.45 for cut-outs (say 0.3, between the matchbox at 0.21 and the globe at 0.44): the corpus would then
  keep the globe at 60%. It is the same boundary seen from the other side and the data is two images a side; the
  cut is left where photos already had it so that "bright" means one thing.

## Consequences

- The cut is thin on one image. `wikipedia.png` sits 0.012 under it (0.437), so a globe two points more opaque
  would have kept it at 60%. The two matches are far from it (0.06 and 0.21) and the matchbox, which was 0.453 against
  0.45 under the old rule, now has a wide margin. The calibration rests on 2 pale sticks and 2 corpus graphics.
- The corpus had no class of pale objects on transparency (it had dark cut-outs, wordmarks and graphics). It has one since
  2026-12-22 (the section "Corpus class"), still with nothing on the `dim` side, so the cut can be re-cut on it only upwards.
- An image over 19 200 px² is held at 40% while it is analysed (`PENDING_BRIGHTNESS`). The top match goes 40% →
  100% instead of 40% → 60%, a jump the burnt match already made.
- A white or near-white object on transparency (a white logo, a white shirt on a cut-out) is still `glare`
  (near white ≥ 0.3), at 40%, whatever its share of the box. Whether that is right for a small share is not decided
  here.
- `tools/triage_corpus/verdicts.py` and `old_vs_new.py` carry the port (`meanY × opaque`).
- The rule adds a multiplication to a branch that already ran. Not timed.

## Revisit when

- Carlos finds a pale cut-out too bright on a page: compare its box mean with the table and see whether the cut
  moves for cut-outs only.
- The corpus has a pale cut-out at a box mean of 0.45 or more that is not near white (the class `light-cutout` has none yet):
  re-cut 0.45 on it with `light_cutout.py`, and look at the Wikipedia globe and the matchbox first.
- A white-on-transparency image (`glare` regardless of area) is found too dark: that tier would need the same view.
