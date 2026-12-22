# 0018. A bright subject on a white backdrop is dimmed to 40% too

Status: accepted (2026-12-22). Extends the rule of `adr/0016-dark-subject-on-white-backdrop.md` from `none` to `dim`,
and keeps `adr/0017-light-cut-out-not-dimmed.md` intact.

## Context

adr/0016 made a white-edged image `glare` (40%, reason `white-backdrop`) when it would otherwise have been `none`.
It left open the same shape one tier up: a product shot whose mean is 0.45 or more is `dim` (60%, reason `bright`)
and keeps its white sheet at 60%, lighter than the 40% of the neighbour beside it. In the Amazon "kettle" screenshot
(2026-12-21) the backdrop of a `dim` shot is grey 147 beside grey 98 for a `glare` one.

What decides the tier of a white sheet is how much of the box the product leaves white, and that is a near miss:
the 10 Amazon image URLs (8 products) that were `dim` all have near white 0.25-0.28, just under the 0.3 cut of
"mostly white". A product a little smaller in its frame is `glare` and its neighbour is not.

## Decision

- In the "bright" branch of `triageImage` (mean luminance ≥ 0.45 and not a `light-cut-out`), a ring share
  `borderNearWhite` ≥ 0.5 (the same `MIN_BACKDROP_BORDER`) returns `glare`, reason `white-backdrop`, instead of
  `dim`. The same white has to land at the same grey as its neighbour's: the argument of adr/0016.
- Only an image that fills its box can have a backdrop: the rule applies when `transparent` is under 0.3
  (`MAX_BACKDROP_TRANSPARENT`). For a cut-out the ring is the object's own edge pixels and says nothing about a
  backdrop (adr/0017). A bright cut-out with a pale edge stays `dim`.
- The order inside the bright branch is: `light-cut-out` first (adr/0017, unchanged), then this rule, then `dim`.
  The dark branch (adr/0016) is unchanged.

## Evidence

Amazon "kettle" page, 2026-12-22. The repo's own `imageStats` and `triageImage` on a 64-pixel nearest-neighbour
sample of every large `<img>` of one settled probe dump (the same pixels read with the old source and the new one):

- 10 of the 42 distinct image URLs of the dump change, all `dim`/`bright` to `glare`/`white-backdrop`; no other
  verdict changes. They are 8 products (two appear at two sizes): ring 0.62-0.90 (all but one at 0.74 or more),
  near white 0.25-0.28, mean 0.45-0.68, dark share 0.01-0.27, transparency 0. A few rows are missing from one read
  or the other because the offline tool's download of that image was reset (1 in the old read, 2 in the new).
- In the browser, with the new debug build in a throwaway headless Firefox (`tools/sites_live_check.py`), two runs
  with a 20 s settle: 45 large images each, all 45 `data-myeyes-image="glare"`, none `dim`, none `pending`. The 10
  moved URLs are on the page 11 times in one run and 9 in the other, every one with `filter: brightness(0.4)`, the
  filter of the glare shots whose white backdrop reads grey 98 in the screenshot (the two `mostly-white` products
  at the top). None of the moved shots is inside the top screenshot, so grey 98 on a moved backdrop was not sampled
  itself. The check said `ok` (bright share 3% at the top, 2-3% below).
- Corpus of adr/0003 (101 images, `tools/triage_corpus`, 505 samples): `verdicts.py` 0 violations, its port
  agreeing with the real `triageImage` on 505 of 505, `old_vs_new.py` the same as before the change. The corpus
  cannot test the rule: its only `dim` image is the warming-stripes graphic (ring 0.15-0.16).
- Negative side, 172 Wikipedia photographs from 15 pages chosen to be bright (snow, cloud, salt flat, glacier, fog,
  beach, wedding dress, polar bear, swan, white sands, arctic, lighthouse, greenhouse, high-key lighting, product
  photography; Wikimedia thumbnails): 22 land in the `dim` tier, the ones this rule could move, and the highest
  ring among them is 0.40 (a glacier; median 0.07), so none moves. The sweep counted 39 photographs with a mean of
  0.45 or more; the other 17 did not come out `dim` (an earlier rule gave them another tier), so this rule never
  reaches them, and they were not tabulated by ring. A photograph has a sky or a ground at its edge, not a studio
  sheet.

## Alternatives

- Leave it at 60% (adr/0016's consequence as written): the same sheet shows two greys on one page, and which one
  depends on whether the product fills 70% or 75% of the frame. The cliff is the defect.
- Lower the near-white cut (0.3) to 0.25: it also reaches photos with no backdrop (a sky, a snowfield) and puts
  the whole page's judgement of "mostly white" on one number. The ring says what is wanted: white all round.
- Apply the ring rule to cut-outs too: their ring is the object's edge, so a pale stick would be dimmed hard again,
  undoing adr/0017.
- A 50% tier for white-edged `dim` images: one more strength to explain, for a difference of ten points on a sheet.

## Consequences

- A bright photograph whose edge is white by exposure (a high-key portrait, a product on a white table cropped
  tight) is dimmed to 40% instead of 60%. 40% is the gentler end for a photophobic reader; the cost is a darker
  picture. None turned up in the sweep, so this side rests on 172 photographs with no
  white-edged bright one, and on the Amazon page for the positive side. The ring cut 0.5 is thin: the Amazon dims
  sit at 0.62-0.90, the brightest photograph measured at 0.40.
- The 0.3 `transparent` guard is a second cut with the same weak support: no corpus image has a bright, white-edged,
  half-transparent shape. It follows the cut-out reasoning of adr/0017.
- The mean of a `glare` image is not looked at after this rule, so a bright and a dark white-backed product share
  one strength.
- `tools/triage_corpus/verdicts.py` and `old_vs_new.py` carry the port (the bright branch).
- adr/0016's consequence on this point is superseded here.

## Revisit when

- A bright photograph is dimmed to 40% that should not be: compare its ring, near white and transparency with the
  Amazon table, and see whether 0.55 or a dark-share condition separates it.
- The corpus gets a bright product shot on white (the task that adds a light cut-out class could add one):
  re-cut the 0.5 on it.
- A shop's studio sheet is light grey rather than white (Y ≤ 0.8): its ring stays under 0.5 and the shot stays
  `dim`, as adr/0016's revisit note says.
