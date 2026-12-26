# Image-triage corpus tools

Rebuild, measure and judge the corpus of 118 real images (the 101 that `adr/0003-image-triage-signals.md` cut
its three thresholds on, `MIN_LINE_ART_FLATNESS` 0.35, `MIN_DIAGRAM_EXACT_TOP64` 0.86 and, for the CSS
background path, `MIN_BACKGROUND_EXACT_TOP64` 0.87, plus the 17 pale cut-outs of `adr/0017`'s 0.45 cut), so they
can be cut again when a real page shows a lossless product shot inverted, a chart dimmed that should be
inverted, a lockup left dark on dark, or a pale object dimmed.

**No image is kept here.** They are other people's files. `corpus.json` is the list (class, name, where each
one comes from) and `fetch_corpus.py` rebuilds the directory. A measured run (`RUN.json`) holds the raw pixels
of every sample, tens of MB of the same files: it goes outside the repo (`run_measure.py` refuses a path
inside it; `.gitignore` catches a stray `measure_*.json`).

Run everything from this directory unless a command says otherwise. `fetch_corpus.py`, `run_measure.py` and
`verdicts.py`, `css_gate.py` and `strip_pixels.py` need only Python 3.9+ and the standard library (and Firefox
for the screenshots and the measurement). `features.py`, `pivot.py`, `darkart.py`, `gate_eval.py` need numpy; `derive_lossless.py` and
`montage.py` need Pillow and numpy. Run the ones that read the downloaded files with `python3 -I`.

## The corpus

| class | n | what | expected |
|---|---|---|---|
| `graphic` | 33 | charts, plots, formulas, documents, logos on white and on transparency | invert (not enforced) |
| `wordmark` | 16 | dark lettering on transparency | invert when rendered 48 px or more (5 known exceptions below) |
| `dark-cutout` | 12 | shaded phones, cameras, laptops, earbuds on transparency | never invert |
| `light-cutout` | 17 | pale objects on transparency: eggs, cheese, food, coins, a match, a console (see below) | never invert |
| `product-lossy` | 12 | product shots on white, JPEG (Amazon) and lossy WebP (eBay) | never invert |
| `product-lossless` | 26 | product shots on pure white: 14 from Wikimedia Commons, 12 `derived-*` | never invert |
| `photo` | 2 | ordinary photos | never invert |

`corpus.json` rows are one of three kinds: `url` (downloaded), `page` + `window` (a screenshot of the page in a
throwaway headless Firefox: `doc-rfc.png`, `table-wikipedia.png`) and `derived_from` (made by
`derive_lossless.py` from a lossy file: near-white pixels snapped to `#fff`, as a seller who exports a studio
shot as lossless would have it). `bytes` is the size when adr/0003 was measured.

`light-cutout` is the data for `MIN_BRIGHT_MEAN` (adr/0017: a bright image, `meanY` 0.45 or more over its opaque
pixels, is `none/light-cut-out` when `meanY * opaque` is under 0.45 and `dim/bright` otherwise). It was added
2026-12-22 and is the class the cut is judged on, with `light_cutout.py` below. Its members are not graded `dim`
or `none` (the cut is a design choice, not a label): `verdicts.py` only asks that none invert. 3 of the 17 are the
pieces of the page that raised the question (the nicklevesque.com matchbox and matches); the 14 others are
Wikimedia Commons PNGs with real transparency found with the queries below. The class is NOT yet balanced around
the cut: no member reaches a box mean of 0.45 (the highest is 0.39), so the `dim` side of the cut still rests on
a chart (`wikipedia.png`, 0.44 and `none`). Only 5 of the 17 reach the bright test at all (the 12 others have a
mean under 0.45 over their opaque pixels and are `none/ok` before it).

What drifts: a URL can die (`FAILED`) or serve another file (`CHANGED`, a different size), and a screenshot
changes with its page (the Wikipedia table is the busy chart at `exactTop64` 0.82: a new screenshot is new
data, not the ADR's number). The thresholds were not cut on a changed file; say so in the ADR if you re-cut on it.

## Rebuild and measure

```
python3 fetch_corpus.py /tmp/triage_corpus_data                      # also runs derive_lossless.py; minutes: Wikimedia is paced
node build_measure.cjs ../.. .                                       # bundles src/utils/image-triage.ts + measure.js here
python3 run_measure.py /tmp/triage_corpus_data /tmp/measure_run.json # throwaway headless Firefox; 19 s for the 118 images (Intel Mac, 2026-12-22; 8 s for the 101 the day before; once it hit the 300 s timeout: rerun with --timeout 90)
```

`measure.js` draws every image the way `src/inject/image-triage.ts` does (canvas `drawImage`, smoothing off)
at 11 sample policies (sides 48, 56, 64, 72, 80, 96, 128, 192 and areas 4096, 8192, 16384; to measure another
policy add it to `CONFIGS`), runs the real `imageStats` and the real `triageImage` on each sample and posts
stats, the verdict and the raw pixels back. It also draws the 10 CSS-path samples of "The CSS background path"
below (`css*` and `pre_css*`; `verdicts.py` and the other 64 px scripts ignore them). The Firefox profile is a temporary one with microsecond timers, never
yours. Re-measure after any change to `src/utils/image-triage.ts`: the bundle is built from the current source.

## Judge a threshold

```
python3 -I verdicts.py RUN.json                 # per image: the verdict at side 64 and over sides 48-80; flags a class that breaks
python3 -I verdicts.py RUN.json --exact64 0.88 --line-art-flatness 0.4   # what a candidate cut would do
python3 -I old_vs_new.py RUN.json               # every (image, side) whose verdict differs between the old rules and the new
python3 -I light_cutout.py RUN.json [--cut 0.45] # the light cut-outs against adr/0017's cut: box mean, verdicts, and per cut how many images each side takes
python3 -I branch_entry.py RUN.json             # who enters the dark-art branch, and the stats of wordmarks that do not
python3 -I darkart.py RUN.json                  # flatness of the branch's members over sides 48-192 (the 0.35 cut)
python3 -I gate_eval.py RUN.json                # sweep of exact-colour gates for the diagram rule (the 0.86 cut)
python3 -I features.py RUN.json side64          # candidate signals of every sample (soft steps, top-K shares, colour count)
python3 -I pivot.py RUN.json side64,side128 flat,x32   # the same signals side by side for several sample policies
python3 -I montage.py sheet.png FILE...         # contact sheet, to look at images
```

On the corpus as adr/0003 left it, `verdicts.py` prints `violations: 0 (and 5 known limits)`: the five wordmarks
that never enter the dark-art branch (grey lettering, white parts, too little transparency) are a limit of its
entry test, not of the thresholds. `old_vs_new.py` lists three changes from adr/0003: the Gmail lockup (none to invert), the
bottles on white (invert to glare) and the Wikipedia table (invert to glare); and, since adr/0016, the three System76
desktops on white (none to glare); the Brooklyn masthead at side 56 (none to glare) was a fourth until adr/0018's amendment
of 2026-12-23, which keeps a cut-out out of the white-backdrop rule (it is `none` there again); and,
since adr/0017 (`light-cutout`, 2026-12-22), the pale cut-outs that the old rules dimmed: the 1915-S coin, the Ensalada
rusa, Mustaleima, Chicken_egg and the top match, all `dim` to `none` at every side, as `wikipedia.png` and two sides
of the Auswanderung chart already were. That is 13 lines in all (re-measured 2026-12-25, 118 images). The matchbox is not
one of them: its `meanY` of 0.446-0.450 sits just under the 0.45 cut, and the amendment's `transparent < 0.3` guard on the
dark tail makes it `none/ok` at all 11 sample policies, not at the sides where its ring happens to be white. Any other line
is news. The white-backdrop rule for a bright subject (adr/0018, `dim` to `glare`) adds none: the
corpus has no bright product shot on white (its only `dim` image is a graphic, the warming stripes, with a ring of 0.15), so that rule
rests on live pages (`tools/sites_live_check.py`), not on a run of this corpus.

`verdicts.py`, `old_vs_new.py`, `branch_entry.py`, `darkart.py` and `gate_eval.py` hold a PORT of the rules.
`verdicts.py` checks its port against the real `triageImage` verdict stored in the run and says OUT OF DATE when
they disagree: when it does, update `verdict()` and then the others from `src/utils/image-triage.ts`.

## Cost

`NOSORT=1 node build_measure.cjs ...` builds the bundle without the exact-colour work for an A/B in Firefox
(`ONLY=1` for repeated timing runs); `time_summary.py label=RUN.json ...` summarizes them and
`node time_stats.cjs ../.. RUN.json` does the same in Node. Both patch the source by string and throw when
`src/utils/image-triage.ts` no longer has those lines. Timings need a quiet machine: with other builds running
the medians move by a factor of 2-3.

## Add an image, or find more

Add a row to `corpus.json` (a page that went wrong: its image URL, the class it should be treated as) and run
`fetch_corpus.py` again: it fetches only what is missing. To find candidates on Wikimedia Commons:

```
python3 wm_find.py "product photo white background" "packshot" > candidates.txt     # MIMES=image/jpeg for photos
```

The queries that built the corpus: lossless products on white: "product photo white background", "isolated on
white background", "studio shot white background", "packshot", "bottle white background", "shoe white
background"; dark cut-outs and wordmarks on transparency: "black headphones transparent background", "camera
transparent background", "smartphone transparent background", "laptop transparent background", "black sneaker
transparent background", "speaker transparent background", "black wordmark logo transparent", "company logo
black text", "newspaper masthead logo", "brand wordmark png". Charts came from a Commons search too (a
stride-6 pick of 176 candidates); their final URLs are in `corpus.json`. Pale objects on transparency
(`light-cutout`): "egg transparent background", "cheese transparent background", "food transparent background",
"coin transparent background", "croissant transparent background", "wood transparent background" and the like. Keep
a candidate that has real transparency (`opaque` under 0.98) and is not near-white: `light_cutout.py` is the
screen. `wm_find.py` retries when the Commons search says it is too busy (it often does) and reports `FAILED` for
a query it could not run: "0 new" is a real zero. When screening candidates by hand, use the linear luminance
of `imageStats`: a gamma-encoded mean read about 0.2 too high (Cheese-picodon 0.59 against the repo's 0.33).

## Re-cutting

1. Put the failing image in the corpus, fetch, build, measure.
2. `verdicts.py` and the sweeps show which group it falls in and the margin to the others; cut in the widest gap
   of the groups, as adr/0003 does (the tables there are what `darkart.py` and `gate_eval.py` print).
3. Change the constant in `src/utils/image-triage.ts`, the stats rows in "triage of real images" in
   `tests/unit/utils/image-triage.tests.ts` (stats only: never an image) and the port in these scripts.
4. Write the new numbers into an ADR, and the live check (`tools/triage_live_check.py`) on the debug build.

The CSS `background-image` path (`src/inject/dynamic-theme/image.ts`, a 32 px sample) has its own gate
(`MIN_BACKGROUND_EXACT_TOP64`) and its own sample budgets: re-cut it with the next section, not with the 64 px
ones above. Step 3 for it is the constant, the "flat background graphic" rows of the tests (`css_gate.py RUN.json
rows` prints them) and the port in `css_gate.py`.

## The CSS background path (the 0.87 cut)

`dynamic-theme/image.ts` samples about 1024 pixels of a CSS `background-image` (32 x 32 =
`MAX_ANALYSIS_PIXELS_COUNT`; `k = sqrt(1024 / pixels)`, sizes rounded up, smoothing off) and `getBgImageValue`
inverts a light one only when `isFlatBackgroundGraphic` says so. `measure.js` draws every corpus image that way
at seven budgets around it (`css784` .. `css2304`: the jitter a different shape or a changed budget gives) and, for
the images over 512 x 512, at three budgets after resizing to 512 x 512 first (`pre_css900/1024/1296`, smoothing
on: a site serving a smaller file; a bigger light image is overlaid before the gate, `isLarge`). Each such row
also carries the flags `getBgImageValue` reads (`bg`: light, transparent, solid, large, JPEG, and the real
`isFlatBackgroundGraphic`). **If `MAX_ANALYSIS_PIXELS_COUNT` changes, change the 1024 in `measure.js`'s `CONFIGS`
(and the budgets around it) and measure again.**

```
python3 -I css_gate.py RUN.json sweep             # per cut T: products still inverted (bad) and charts that stop being inverted (cost)
python3 -I css_gate.py RUN.json sweep --cut 0.88  # a candidate cut, also in the table
python3 -I css_gate.py RUN.json list [css1024]    # every image at one budget: the flags, the stats, who reaches the gate (a large one, like the Wikipedia table, never does) and who is inverted
python3 -I css_gate.py RUN.json jitter            # the images that reach the gate, at every budget (* inverted at the cut, - held)
python3 -I css_gate.py RUN.json flat              # flatness of the products at 32 px against 64 px
python3 -I css_gate.py RUN.json rows              # the stats rows of the unit tests ("flat background graphic"), plus the Wikipedia table
python3 -I strip_pixels.py RUN.json OUT.stats.json side64 css784 css900 ...   # a copy without pixels or timings, safe to commit
```

`css_reference.stats.json` is a re-run of what adr/0003's CSS section was cut on, stripped of pixels and timings
(the `side64` rows and the 10 CSS configs; Firefox 162, the corpus files fetched 2026-12-11). `css_gate.py` reads it as
it reads a run, so the ADR's numbers are checkable without Firefox:
`python3 -I css_gate.py css_reference.stats.json sweep` says 88 rows reach the gate, 14 images, 1 of them a product
(the bottles); `bad 0 cost 0` for the cuts 0.85-0.88, `bad 2` at 0.84 and `cost 1` at 0.90. A new run on the same
files and the same Firefox gave the same CSS stats row for row (checked 2026-12-13: 752 of 752 rows identical to
the two runs the ADR was cut on).

A row "reaches the gate" when `getBgImageValue` gets to `isConfidentGraphic` for it: light, not transparent, not a
solid colour, not large, not a JPEG, and `isFlatGraphic`. The gate and its flags are PORTED in `css_gate.py` and
`measure.js`; `css_gate.py` checks its port of `isFlatBackgroundGraphic` against the real one in every row
(`bg.flat`) and says OUT OF DATE when they disagree. The flags are a port of `analyzeImage`, which is not
exported, so nothing checks them: when `analyzeImage` or `getBgImageValue` changes, read `cssSample` in
`measure.js` and `reaches` in `css_gate.py` again.
