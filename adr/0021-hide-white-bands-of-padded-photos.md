# 0021. White bands that a site pads its photos with are hidden, and the photo is judged without them

Status: accepted (2026-12-28). Builds on `adr/0016-dark-subject-on-white-backdrop.md` and
`adr/0018-white-backdrop-bright-subject.md`; does not change `triageImage`.

## Context

A report from vivastreet.co.uk (2026-12-26, site on Auto) said: "vivastreet adds white bands to photos to make them
square. Can we use a mask to make white pixels transparent or dark? Vivastreet is not the only one." The screenshot
shows a portrait photo with flat grey bands left and right: the white of the bands, dimmed to `glare` (40%, grey 102).

The bands are in the file, not in the CSS. Vivastreet bakes every photo onto one canvas on its server: 872×768 for
`large` (840×740 and 1024×902 for a few), `medium` 466×410, and the `<img>` draws it stretched to its box
(`object-fit: fill`, 895×788 on an ad page) or with `cover` in a box of the same shape (466×411 for a 466×410 file,
on a listing). So the white is the brightest thing on the page, the dark theme cannot reach it (it is pixels), and
the triage makes it worse: the bands raise the white share over the 0.3 "mostly white" cut, so a whole dark photo is
dimmed to 40% for the sake of its padding.

## Decision

- **Find the bands** (`findWhiteBands`, `src/utils/image-bands.ts`, pure): the run of whole columns (rows) from each
  edge that are paper white from end to end. Paper white is alpha ≥ 128 and every channel ≥ 240 (the white of a lossy
  encoder, 252-255, is in; light grey, cream and transparency are out). A column or row is white when at most 1% of
  its pixels are not. Four shares come out: left, top, right, bottom.
- **Only padding counts, not a backdrop.** Padding lies on one axis: the bands of the padded axis add up to 8% of it
  or more (`MIN_PADDED_AXIS`), those of the other axis to 8% at most (`MAX_OTHER_AXIS`, the white a photo has along
  its own edge), and 25% of each side is left over (`MIN_CONTENT`). A product shot on a studio sheet is white on both
  axes and is left to adr/0016 and adr/0018.
- **Widen each band by one cell of the sample.** A band is measured in cells of a 256 px sample, and the file's true
  edge lies somewhere between the last white cell and the first of the photo, up to a cell (3.4 file px of 872) past
  it. Cut at the last white cell, the clip left a line of padding white beside it: 10 of the 23 photos below, by up to
  1.7 CSS px on an ad page. For a reader with photophobia a bright line next to dark sides is the defect itself. A
  band one cell wider is never short, and costs at most 5.2 CSS px of the photo's own edge per side.
- **Hide them with `clip-path: inset()`**, each side by its own band, as shares of the image's own box. It works under
  both engines (Dynamic's filters are not needed: the page's own dark shows through the clipped part) and keeps the
  layout as it was. Set inline, `!important`, by the shell, and taken off only by the shell wherever it takes its mark
  off (another `src`, an error, a broken image, `stopImageTriage`). A clip the page set itself is left alone, and then
  the element gets the whole file's treatment, not the photo's: the white is still on show.
- **Judge what is left, and be brighter than the whole file only when the padding was the cause**
  (`treatmentWithoutBands`). The photo without its bands is drawn out of the same 256 px sample, sampled to 64 px with
  no smoothing, and goes through the unchanged `triageImage` as an image of its own size (the box minus the bands).
  Its treatment is taken when it is as dark as the whole file's or darker. When it is brighter, it is taken only if
  the edge of what is left is not light (`borderNearWhite` under 0.375, `MAX_BRIGHTER_RING`): a photo with a light
  backdrop of its own and a thin pure-white margin would otherwise jump from 40% to full brightness when the margin
  goes, the cliff adr/0016 and adr/0018 removed. Else the whole file keeps its verdict and no clip is made. An
  `invert` (a diagram, a wordmark), whole or left over, is never touched: the inversion darkens its white with the rest.
- **Only where the bands are where the shares say.** The shares are the image's, so they are the box's when the picture
  is stretched to it (`object-fit: fill`) or the box has the image's own proportions (±3%, the pixel a box is off by).
  A `cover` or `contain` box of another shape puts the bands elsewhere and gets the old verdict and no clip. The content
  box is what counts: padding and border of the `<img>` are taken off. An element with another fit is watched
  (`ResizeObserver`) and looked at again when its box changes shape.
- **Two samples, a cheap test first.** The 64 px sample the triage already draws says whether there may be bands
  (the same function, the same cuts); only then the file is drawn again at 256 px to place their edges. The 64 px
  verdicts, which every cut of adr/0003-0018 was made on, are unchanged. This costs a second `drawImage` and
  `getImageData` (256×224×4 bytes) for the images that pass the test: 7 of 118 in the corpus, 23 of 66 on vivastreet.
- No permission changes, no new setting, no message.

## Evidence

All with the repo's own code on nearest-neighbour samples (the shell draws with smoothing off), 2026-12-28.

- **66 vivastreet photos**, the `large` image of the first ads of three non-adult categories (home appliances,
  furniture, cars). 54 are 872×768, 11 are 840×740, 1 is 1024×902. 23 get bands, and all 23 change treatment:
  22 `glare` to `none` and 1 `glare` to `dim` (the photo is bright, the rest of it was the padding). The 43 others
  have no bands and no change. Of the 23: 12 are a padded portrait (symmetric, 9% to 27% a side, nothing on the other
  axis), 4 the same with a rim of the photo's own white on the other axis (about 2-6% in all), 3 have unequal bands at
  the two sides (all with a rim), 2 are rows above and below a wide photo (about 9% and 10% together) and 2 are a
  photo placed against one edge of a canvas (55% left; 31% top). One more photo, with 2.3/3.9% bands (6.2%), is under
  the 8% cut and keeps its `glare`, as before. What is left of the 23 has a ring (`borderNearWhite`) of 0.00-0.32.
- **118 corpus images** (adr/0003's 101 and adr/0017's 17, the last measured run, 64 px samples for the test and 192 px
  for the edges): 7 pass the test and 6 have bands. 2 are `invert` (a wordmark, a screenshot of a document) and are
  never touched. 2 are `glare` product shots on white with a clean margin (`amz1`, its derived copy: the content
  is `glare` too, ring 0.71): they get the clip at the same 40%. 2 would have been brightened without the ring rule: the
  Thelio shot (white margins 5.8/5.2 and 6.3/2.6%, content `none`, ring 0.43) and the shoe detail (17.1% below and
  3.6% right, content `none`, ring 0.46). The first draft judged the content alone and brightened them; they are the
  case adr/0016 and adr/0018 were written for, so they now keep `glare` and have no clip. **0 of 118 change tier.** The
  ring cut, 0.375, sits between the 23 vivastreet photos (0.00-0.32) and these two (0.43 and 0.46): thin, and made on
  that evidence only. A Scotland electricity chart passes the 64 px test and has no bands at 192 px.
  The 8% cut leaves out four more at 4.3-6.5% that the first draft (4%) caught, which were a thin white edge and no
  padding; the lowest real padding in the 66 is 8.9%, so the cut sits between the two groups.
- **The clip reaches the edge**: for the 23 photos, the full-resolution run of white columns and rows against a
  Firefox-style 256-cell nearest sample (a throwaway script, not kept). Cut at the last white cell, 10 of
  the 23 left white beside the clip, 1.7 CSS px at most on a 895 px box. One cell wider, none do, and the clip is up to
  5.2 CSS px past the true edge.
- **Browser**: the debug build in Carlos's Firefox on non-adult vivastreet pages (the site ran the Filter engine there,
  `data-darkreader-mode=filter`). The ad page of the fridge-freezer (`fill`, 895×788): `clip-path: inset(0% 26.563%)`
  before the widening, the photo at full brightness between dark sides. The listing of the Cambridge appliances
  (`cover`, 466×411 box for a 466×410 file) after it: the three thumbnails clipped to 16.016%, 26.953% and 8.984%,
  the washing machine of the report with dark sides and no white line beside them (screenshot read). In a throwaway
  headless Firefox with the Dynamic engine (`tools/triage_live_check.py --expect-clip`): the padded fridge file
  `inset(0% 26.953%)`, an unpadded photo `none`, and a one-sided one `inset(0% 0% 0% 54.688%)` (before the widening).
- **Unit tests** (`tests/unit/utils/image-bands.tests.ts`, 35): the bands on both axes and at one side, the widening,
  JPEG white, a stray pixel, an edge line, a thin white, a studio sheet, a rim of the photo's own, white and light grey
  and cream and transparency (not white), the crop and its triage, the clip string, the box rule, and the rule for
  when the photo may be brighter than the file. `just myeyes test`: 519 jest tests and the 99 tool tests pass.

## Alternatives

- **Make every white pixel transparent** (the report's own suggestion, a per-pixel mask): a white washing machine, a
  paper, a snowfield and the white of an eye are white too, and would be erased. The padding is not "white pixels", it
  is whole lines of them at the edge. A geometric clip hides exactly the padding, whatever it is made of, and no
  content, since a line of 99% paper white has none.
- **Make the white dark with a filter** (invert or `mix-blend-mode: multiply`): needs a mask to tell bands from
  photo, which is the same detection, and a filter that does not work in the Filter engine.
- **Clip only the part both sides share** (`min(left, right)`): looser, but the one-sided bands above would stay
  white, and the white of the other side is as much padding. A band is hidden by its own measure.
- **Always judge the photo that is left, with no ring rule** (the first draft): 0 of the 66 vivastreet photos need the
  rule and 2 of the corpus's 6 do; without it a product shot on a studio sheet goes from 40% to full brightness
  because of a margin of 5% of its width.
- **Draw the clip with a CSS custom property and a rule in each engine's sheet** instead of inline: the sheet is
  swept by the dynamic theme's teardown (the shell puts it back); an inline clip is the image's own and goes with it.
- **Re-judge on one 64 px sample** by zeroing the bands in the stats: the crop would have 40-60 columns, and the
  flat runs the triage counts would change; a re-sample of the crop has the same 64 px the cuts were made on.

## Consequences

- A padded photo is shown between dark sides at the brightness the photo itself earns, not a dimmed rectangle.
- `clip-path` also clips a border, a `border-radius` and a `box-shadow` of the `<img>` on the hidden sides, and the
  area outside it no longer takes the pointer (a link around the `<img>` still does). The hover-reveal of a dimmed
  photo reveals what is left. The widening takes up to 5 CSS px of the photo's own edge on each hidden side.
- Only `<img>`. A padded photo set as a CSS background (the dynamic theme's own path, `glare-fixer`) keeps its bands.
- A photo that is padded in a box of another shape (a square `cover` thumbnail of a portrait) keeps its bands, since
  where they fall depends on the crop; the old verdict applies. So does a photo with a light backdrop of its own.
- A site whose padding is not white (a grey canvas) is not touched: this finds paper white only.
- It rides on image triage: with "Tame bright images" off (`tameImages`, a phone's default since adr/0019) or on a page
  that is already dark, there is no clip, and `stopImageTriage` takes every clip off.

## Revisit when

- A report shows padded photos in `cover` boxes of another shape (a grid of squares): then the bands could be found
  where the crop puts them (a clip in pixels from `getBoundingClientRect`), at the cost of a layout read per image.
- A photo has its own near-white edge that is hidden and looked wrong: the 99%, `MIN_PADDED_AXIS` and ring cuts were
  made on one site and a corpus of product shots.
- A padded photo whose own backdrop is light (a white appliance on a white wall, with bands) keeps the whole file's
  `glare` and its bands: if that is reported, clip it too and keep the verdict (the clip does not need the content
  verdict to be brighter).
- Padding by another site turns up that is not paper white (a light grey canvas): a tolerance, or a colour of the
  frame read from the corner.
- Background images and `<picture>` art direction: not looked at.
- `data-darkreader-mode=filter` was the engine of the vivastreet tabs read on 2026-12-28 in his Firefox, while the
  report says Dynamic. Both engines work with this change. Answered on 2026-12-29: a report only says the site's
  engine at that moment, and the engine is a per-site pick he flips with the default `Alt+Shift+T` (or a popup card):
  with no saved themes the cycle is Dynamic ↔ Filter+, and the second press deletes the pick, so none is left in
  his settings (read 2026-12-29: default Dynamic, no vivastreet entry). The two 2026-12-27 reports, one minute
  apart, already said Dynamic then Filter+. No code path moves a Dynamic site to Filter+ by itself; the key press
  itself was not logged, so that part is inferred.
