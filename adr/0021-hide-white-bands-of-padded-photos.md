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
the triage makes it worse in two ways: the bands raise the white share over the 0.3 "mostly white" cut, so a whole
dark photo is dimmed to 40% for the sake of its padding, and what the padding does not decide is decided by a ring
of white that the photo does not have.

## Decision

- **Find the bands** (`findWhiteBands`, `src/utils/image-bands.ts`, pure): the run of whole columns (rows) from each
  edge that are paper white from end to end. Paper white is alpha ≥ 128 and every channel ≥ 240 (the white of a lossy
  encoder, 252-255, is in; light grey, cream and transparency are out). A column or row is white when at most 1% of
  its pixels are not. Four shares come out: left, top, right, bottom.
- **Only padding counts, not a backdrop.** Padding lies on one axis: the bands of the padded axis add up to 8% of it
  or more (`MIN_PADDED_AXIS`), those of the other axis to 8% at most (`MAX_OTHER_AXIS`, the white a photo has along
  its own edge), and 25% of each side is left over (`MIN_CONTENT`). A product shot on a studio sheet is white on both
  axes and is left to adr/0016 and adr/0018.
- **Hide them with `clip-path: inset()`**, each side by its own band, as shares of the image's own box. It works under
  both engines (Dynamic's filters are not needed: the page's own dark shows through the clipped part) and keeps the
  layout as it was. Set inline, `!important`, by the shell, and taken off only by the shell wherever it takes its mark
  off (another `src`, an error, a broken image, `stopImageTriage`). A clip the page set itself is left alone.
- **Judge what is left.** The photo without its bands is drawn out of the same 256 px sample, sampled to 64 px with
  no smoothing, and goes through the unchanged `triageImage` as an image of its own size (the box minus the bands).
  The element gets that verdict; the verdict of the file as a whole is kept for an element where the bands cannot be
  hidden (below). A file whose whole verdict is `invert` (a diagram) is left as it was: the inversion darkens its
  white with the rest. So is a file whose inner part alone would be `invert`.
- **Only where the bands are where the shares say.** The shares are the image's, so they are the box's when the picture
  is stretched to it (`object-fit: fill`) or the box has the image's own proportions (±3%, the pixel a box is off by).
  A `cover` or `contain` box of another shape puts the bands elsewhere and gets the old verdict and no clip. The content
  box is what counts: padding and border of the `<img>` are taken off. An element with another fit is watched
  (`ResizeObserver`) and looked at again when its box changes shape.
- **Two samples, a cheap test first.** The 64 px sample the triage already draws says whether there may be bands
  (the same function, the same cuts); only then the file is drawn again at 256 px, where 1 px is 0.4% of a side, to
  place their edges. The 64 px verdicts, which every cut of adr/0003-0018 was made on, are unchanged. This costs a
  second `drawImage` and `getImageData` (256×224×4 bytes) for the images that pass it: 7 of 118 in the corpus, 23 of
  66 on vivastreet. A band under 8% on a side may be missed at 64 px (1 px there is 1.6%); it is below the cut anyway.
- No permission changes, no new setting, no message.

## Evidence

All with the repo's own code on nearest-neighbour samples (the shell draws with smoothing off), 2026-12-28.

- **66 vivastreet photos**, the `large` image of the first ads of three non-adult categories (home appliances,
  furniture, cars). 54 are 872×768, 11 are 840×740, 1 is 1024×902. 23 get bands, and all 23 change treatment:
  22 `glare` to `none` and 1 `glare` to `dim` (the photo is bright, the rest of it was the padding). The 43 others
  have no bands and no change. Of the 23: 12 are a padded portrait (8.6/8.6 to 26.6/26.6, nothing on the other
  axis), 4 the same with a rim of the photo's own white on the other axis (3-6% in all), 3 have unequal bands at the
  two sides (21.1/16.8, 9.0/15.6, 19.5/15.2), 2 are rows above and below a wide photo (8.9% and 9.3% together) and 2
  are a photo placed against one edge of a canvas (54.7% left; 30.2% top). One more photo, with 2.3/3.9% bands
  (6.2%), is under the 8% cut and keeps its `glare`, as before.
- **118 corpus images** (adr/0003's 101 and adr/0017's 17, from the last measured run, 64 px samples): 7 have
  candidate bands. 2 are `invert` (a chart and a masthead, left alone), 5 are white edges of product shots and
  charts of 7.3-16% on one axis (`amz1`, a shoe, a chart, a Thelio): the clip hides white on a photo that is `glare`
  anyway. The cut of 8% leaves out four more at 4.3-6.5% that the first draft (4%) caught, which were a thin white
  edge and no padding; the lowest real padding in the 66 is 8.9%, so the cut sits between the two groups.
- **Browser**: the debug build in Carlos's Firefox on three non-adult vivastreet pages. The ad page of the
  fridge-freezer (`fill`): `clip-path: inset(0% 26.563%)` and the photo at full brightness between dark sides; the
  second photo of the ad, a rim of its own, `inset(3.111% 18.75%)`. The listing of the Cambridge appliances (`cover`,
  466×411 box for a 466×410 file): the three thumbnails clipped to 15.625%, 26.563% and 8.594%, the washing machine
  of the report with dark sides. Screenshots read for those, not the adult categories. In a throwaway headless Firefox
  with the Dynamic engine (`tools/triage_live_check.py --expect-clip`): the padded fridge file `inset(0% 26.563%)`,
  a dark padded photo 15.625%, an unpadded photo `none`, and a one-sided one `inset(0% 0% 0% 54.688%)`.
- **Unit tests** (`tests/unit/utils/image-bands.tests.ts`): the bands on both axes and at one side, JPEG white, a
  stray pixel, an edge line, a thin white, a studio sheet, a rim of the photo's own, white and light grey and cream and
  transparency (not white), the crop and its triage, the clip string, and the box rule.

## Alternatives

- **Make every white pixel transparent** (the report's own suggestion, a per-pixel mask): a white washing machine, a
  paper, a snowfield and the white of an eye are white too, and would be erased. The padding is not "white pixels", it
  is whole lines of them at the edge. A geometric clip hides exactly the padding, whatever it is made of, and no
  content, since a line of 99% paper white has none.
- **Make the white dark with a filter** (invert or `mix-blend-mode: multiply`): needs a mask to tell bands from
  photo, which is the same detection, and a filter that does not work in the Filter engine.
- **Clip only the part both sides share** (`min(left, right)`): looser, but the one-sided bands above would stay
  white, and the white of the other side is as much padding. A band is hidden by its own measure.
- **Draw the clip with a CSS custom property and a rule in each engine's sheet** instead of inline: the sheet is
  swept by the dynamic theme's teardown (the shell puts it back); an inline clip is the image's own and goes with it.
- **Re-judge on one 64 px sample** by zeroing the bands in the stats: the crop would have 40-60 columns, and the
  flat runs the triage counts would change; a re-sample of the crop has the same 64 px the cuts were made on.

## Consequences

- A padded photo is shown between dark sides at the brightness the photo itself earns, not a dimmed rectangle.
- `clip-path` also clips a border, a `border-radius` and a `box-shadow` of the `<img>` on the hidden sides, and the
  area outside it no longer takes the pointer (a link around the `<img>` still does). The hover-reveal of a dimmed
  photo reveals what is left.
- Only `<img>`. A padded photo set as a CSS background (the dynamic theme's own path, `glare-fixer`) keeps its bands.
- A photo that is padded in a box of another shape (a square `cover` thumbnail of a portrait) keeps its bands, since
  where they fall depends on the crop; the old verdict applies.
- A site whose padding is not white (a grey canvas) is not touched: this finds paper white only.
- Image triage on a page that is already dark is off (`stopImageTriage`), and so is the clip.

## Revisit when

- A report shows padded photos in `cover` boxes of another shape (a grid of squares): then the bands could be found
  where the crop puts them (a clip in pixels from `getBoundingClientRect`), at the cost of a layout read per image.
- A photo has its own near-white edge that is hidden and looked wrong: the 99% and `MIN_PADDED_AXIS` cuts were made on
  one site and a corpus of product shots.
- Padding by another site turns up that is not paper white (a light grey canvas): a tolerance, or a colour of the
  frame read from the corner.
- Background images and `<picture>` art direction: not looked at.
- `data-darkreader-mode=filter` was the engine of the vivastreet tabs read on 2026-12-28 in his Firefox, while the
  report says Dynamic. Both engines work with this change; why the Filter engine ran there is not known and
  is its own question (a task).
