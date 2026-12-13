# Image-triage corpus tools

Rebuild, measure and judge the corpus of 101 real images that `adr/0003-image-triage-signals.md` cut
its two thresholds on (`MIN_LINE_ART_FLATNESS` 0.35, `MIN_DIAGRAM_EXACT_TOP64` 0.86), so they can be cut again
when a real page shows a lossless product shot inverted, a chart dimmed that should be inverted, or a
lockup left dark on dark.

**No image is kept here.** They are other people's files. `corpus.json` is the list (class, name, where each
one comes from) and `fetch_corpus.py` rebuilds the directory. A measured run (`RUN.json`) holds the raw pixels
of every sample, tens of MB of the same files: it goes outside the repo (`run_measure.py` refuses a path
inside it; `.gitignore` catches a stray `measure_*.json`).

Run everything from this directory unless a command says otherwise. `fetch_corpus.py`, `run_measure.py` and
`verdicts.py` need only Python 3.9+ and the standard library (and Firefox for the screenshots and the
measurement). `features.py`, `pivot.py`, `darkart.py`, `gate_eval.py` need numpy; `derive_lossless.py` and
`montage.py` need Pillow and numpy. Run the ones that read the downloaded files with `python3 -I`.

## The corpus

| class | n | what | expected |
|---|---|---|---|
| `graphic` | 33 | charts, plots, formulas, documents, logos on white and on transparency | invert (not enforced) |
| `wordmark` | 16 | dark lettering on transparency | invert when rendered 48 px or more (5 known exceptions below) |
| `dark-cutout` | 12 | shaded phones, cameras, laptops, earbuds on transparency | never invert |
| `product-lossy` | 12 | product shots on white, JPEG (Amazon) and lossy WebP (eBay) | never invert |
| `product-lossless` | 26 | product shots on pure white: 14 from Wikimedia Commons, 12 `derived-*` | never invert |
| `photo` | 2 | ordinary photos | never invert |

`corpus.json` rows are one of three kinds: `url` (downloaded), `page` + `window` (a screenshot of the page in a
throwaway headless Firefox: `doc-rfc.png`, `table-wikipedia.png`) and `derived_from` (made by
`derive_lossless.py` from a lossy file: near-white pixels snapped to `#fff`, as a seller who exports a studio
shot as lossless would have it). `bytes` is the size when adr/0003 was measured.

What drifts: a URL can die (`FAILED`) or serve another file (`CHANGED`, a different size), and a screenshot
changes with its page (the Wikipedia table is the busy chart at `exactTop64` 0.82: a new screenshot is new
data, not the ADR's number). The thresholds were not cut on a changed file; say so in the ADR if you re-cut on it.

## Rebuild and measure

```
python3 fetch_corpus.py /tmp/triage_corpus_data                      # also runs derive_lossless.py; minutes: Wikimedia is paced
node build_measure.cjs ../.. .                                       # bundles src/utils/image-triage.ts + measure.js here
python3 run_measure.py /tmp/triage_corpus_data /tmp/measure_run.json # throwaway headless Firefox; a few minutes
```

`measure.js` draws every image the way `src/inject/image-triage.ts` does (canvas `drawImage`, smoothing off)
at 11 sample policies (sides 48, 56, 64, 72, 80, 96, 128, 192 and areas 4096, 8192, 16384; to measure another
policy add it to `CONFIGS`), runs the real `imageStats` and the real `triageImage` on each sample and posts
stats, the verdict and the raw pixels back. The Firefox profile is a temporary one with microsecond timers, never
yours. Re-measure after any change to `src/utils/image-triage.ts`: the bundle is built from the current source.

## Judge a threshold

```
python3 -I verdicts.py RUN.json                 # per image: the verdict at side 64 and over sides 48-80; flags a class that breaks
python3 -I verdicts.py RUN.json --exact64 0.88 --line-art-flatness 0.4   # what a candidate cut would do
python3 -I old_vs_new.py RUN.json               # every (image, side) whose verdict differs between the old rules and the new
python3 -I branch_entry.py RUN.json             # who enters the dark-art branch, and the stats of wordmarks that do not
python3 -I darkart.py RUN.json                  # flatness of the branch's members over sides 48-192 (the 0.35 cut)
python3 -I gate_eval.py RUN.json                # sweep of exact-colour gates for the diagram rule (the 0.86 cut)
python3 -I features.py RUN.json side64          # candidate signals of every sample (soft steps, top-K shares, colour count)
python3 -I pivot.py RUN.json side64,side128 flat,x32   # the same signals side by side for several sample policies
python3 -I montage.py sheet.png FILE...         # contact sheet, to look at images
```

On the corpus as adr/0003 left it, `verdicts.py` prints `violations: 0 (and 5 known limits)`: the five wordmarks
that never enter the dark-art branch (grey lettering, white parts, too little transparency) are a limit of its
entry test, not of the thresholds. `old_vs_new.py` lists three changes: the Gmail lockup (none to invert), the
bottles on white (invert to glare) and the Wikipedia table (invert to glare). Any other line is news.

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
stride-6 pick of 176 candidates); their final URLs are in `corpus.json`.

## Re-cutting

1. Put the failing image in the corpus, fetch, build, measure.
2. `verdicts.py` and the sweeps show which group it falls in and the margin to the others; cut in the widest gap
   of the groups, as adr/0003 does (the tables there are what `darkart.py` and `gate_eval.py` print).
3. Change the constant in `src/utils/image-triage.ts`, the stats rows in "triage of real images" in
   `tests/unit/utils/image-triage.tests.ts` (stats only: never an image) and the port in these scripts.
4. Write the new numbers into an ADR, and the live check (`tools/triage_live_check.py`) on the debug build.

The CSS `background-image` path (`src/inject/dynamic-theme/image.ts`, a 32 px sample) has its own gate
(`MIN_BACKGROUND_EXACT_TOP64`, adr/0003) and its own sample budgets: measure it with extra `CONFIGS`, not with
the 64 px ones above.
