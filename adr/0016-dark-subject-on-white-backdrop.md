# 0016. A dark subject on a white backdrop is dimmed as hard as a white product shot

Status: accepted (2026-12-22). Adds a rule to the triage of `adr/0003-image-triage-signals.md`. Extended to bright
images by `adr/0018-white-backdrop-bright-subject.md`.

## Context

Image triage (adr/0003) dims a photo when it is "mostly white" (near-white share ≥ 0.3, to 40%) or "bright" (mean
luminance ≥ 0.45, to 60%) and leaves the rest alone. On the Amazon search page for "kettle" (2026-12-21) a sponsored
black glass kettle stayed a full-white slab beside its neighbour, which was dimmed to grey. The base sanity check
(adr/0014) said `ok` with 5% of the screen bright.

The cause is the product, not the page. A dark product on a white studio sheet has less white than the first cut
needs and a mean darker than the second: near white 0.22-0.29 (cut 0.3), mean 0.28-0.36 (cut 0.45), dark share
0.48-0.65. The verdict was `none`, so its backdrop shone next to the dimmed ones. In the first probe run 9 of the 39
large images on that page had no verdict. The same shape appeared on eBay, and will on every shop.

## Decision

- `imageStats` also returns `borderNearWhite`: the share of the opaque pixels on the 64-pixel sample's outer ring
  (first and last row, first and last column) that are near white (Y > 0.8).
- `triageImage`, after the mostly-white and bright checks and before `none`: a ring share ≥ 0.5
  (`MIN_BACKDROP_BORDER`) is `glare` (40%), reason `white-backdrop`.
- It is the glare tier, not dim: the same white has to land at the same grey as its neighbour's.
- The rule sits last, so only images that were `none` change. Nothing is inverted by it.

## Evidence

Offline stats of the page images (the repo's own `imageStats` on a 64-pixel nearest-neighbour sample) and the corpus
of adr/0003 measured in headless Firefox (`tools/triage_corpus`).

| Group | Images | Ring share | Near white | Mean |
|---|---|---|---|---|
| Amazon dark products, were `none` | 8 | 0.70-0.93 | 0.22-0.29 | 0.28-0.36 |
| eBay thumbnail, a boxed pale green kettle, was `none` | 1 | 0.56 | 0.17 | 0.33 |
| System76 desktops in the corpus (lossless), were `none` | 3 | 0.57, 0.69, 1.00 | 0.17-0.28 | 0.23-0.43 |
| BBC News, Goodreads, eBay left `none` | 81 | 0.00-0.42 | up to 0.25 | |
| Corpus photos (cat, Everest) | 2 | 0.02, 0.12 | | |

The highest ring among the 81 left alone: 0.42 (a BBC crowd under a white overcast sky, near white 0.25, dark share
0.43), then 0.37, 0.31, 0.27. Of the 101 corpus images only the 3 desktops change at the shipped sample side (64); over
sides 48-80 one wordmark (the Brooklyn masthead, side 56) goes from `none` to `glare`, which it already is at its other sides
(until 2026-12-23: a cut-out has no backdrop, adr/0018's amendment, so it is `none` at side 56 again).
No graphic, cut-out or photo changes, nothing is inverted, and `verdicts.py` still reports 0 violations, its port
agreeing with the real `triageImage` on 505 of 505 samples.

In the page, with the change, on two runs (the carousel rotates the products): every large image of the Amazon page
has a verdict (38 and 39 images; 30 and 33 `glare`, 8 and 6 `dim`, none left without), and the two sponsored kettles
sit at the same grey. BBC News and Goodreads have the same verdicts as before. The `ok` of the sanity check proves
none of this: it said `ok` with the bug present.

## Alternatives

- Cuts on the stats already there (near white ≥ 0.2 with dark ≥ 0.4): the Amazon products start at 0.22, a Goodreads
  cover is at 0.19 and the BBC crowd photo at 0.25 with dark 0.43, 0.05 under the products' 0.48. Margins of 0.01-0.05
  on a stat the sky and the cover share with the product. The ring is where they differ.
- A site fix for Amazon: the shape is the shop's studio sheet, not Amazon's markup, so it would be redone for every
  shop, and eBay already showed it.
- The dim tier (60%): the backdrop would land lighter than its neighbours at 40%, which is the defect.

## Consequences

- The cut is thin: 0.08 above the sky photo and 0.06 below the eBay thumbnail. It rests on 9 products, 81 other
  images and a corpus with 2 photos and no dark-UI screenshots. It is a measurement, not a law.
- A product shot that is already `dim` (mean ≥ 0.45, ring 0.62-0.90 on Amazon) stayed at 60%, lighter than a
  neighbour at 40%: in the Amazon screenshot its backdrop was grey 147 beside 98 for the glare tier. The rule as
  written here adds a tier only where there was none; `adr/0018-white-backdrop-bright-subject.md` takes the `dim`
  ones to 40% as well.
- A dark photo with a white frame, a portrait on a white sheet, or a chart on white that is not flat enough to
  invert, if its near white is under 0.3, is dimmed to 40%. None turned up in what was measured.
- The ring is 4·64 pixels walked once in `imageStats`. Not timed.
- `tools/triage_corpus/verdicts.py` carries a port of the rule (`s.get("borderNearWhite", 0)`, so older runs still
  load).
- A missed photo stays invisible to adr/0014's check (a few percent of the screen). The proof that every large
  `<img>` has a verdict is the page's `data-myeyes-image` attribute, not the bright share.

## Revisit when

- A product shot stays white with a ring under 0.5: look at its ring first. A light grey backdrop (the eBay boxed
  black kettle beside the green one, ring 0.18, mean 0.35) is not white and is not this rule's business.
- A photo or screenshot is dimmed that should not be: compare its ring, near white and dark share with the table, and
  see whether 0.55 or a dark-share condition separates it.
