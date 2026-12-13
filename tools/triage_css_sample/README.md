# Measuring the CSS background sample (adr/0003, "The CSS background path")

The scripts that cut `MIN_BACKGROUND_EXACT_TOP64` (0.87) for `dynamic-theme/image.ts`, whose
sample is about 1024 pixels, not the 64 px one of `<img>` triage. They are a variant of
`../triage_corpus/` (same corpus, same throwaway Firefox) that draws each image the way
`analyzeImage` does (smoothing off, `k = sqrt(budget / (w*h))`, `ceil` sizes) at several pixel
budgets (`css784` to `css2304`, and `pre_css*` for an image first resized under 512×512).
Folding them into `../triage_corpus/` is a TODO task; until then they stand alone.

- `build_measure.js`, `measure.js`, `run_measure.py`: bundle `src/utils/image-triage.ts` and run
  it in a headless Firefox over the corpus data dir (`../triage_corpus/README.md` says how to
  fetch it). Needs the corpus images, which are other people's files and are never committed.
- `css_run1.stats.json`, `css_run2.stats.json`: two runs of that, one row per image and budget,
  with the real `imageStats` of each sample. The raw 32 px pixels were dropped (third-party
  image data), so `gate_sweep.py`, `jitter.py` and `css_gate.py`, which read them, need a fresh
  `run_measure.py` run first. Run 2 adds the 45 `pre_css*` rows; on the 707 rows both have, the
  stats are identical (the measure is deterministic).
- `rows.py`: prints the stats rows in the order of the unit tests' `real(...)`, from a
  `.stats.json` (`python3 -I rows.py css_run2.stats.json`). It reproduces the rows in
  `tests/unit/utils/image-triage.tests.ts` ("flat background graphic").
- `gate_sweep.py`: for each cut T, how many products stay inverted (bad) and how many charts stop
  being inverted (cost), over the rows that reach the gate (light, not transparent, not solid, not
  a JPEG, at most 512×512, `isFlatGraphic`). The 88 rows and 14 images of the ADR come from here;
  T from 0.85 to 0.88 costs nothing.
- `jitter.py`, `css_gate.py`: the spread of the three stats per budget, and which images the CSS
  path inverts today.
- `flat_compare.py`: the flatness of the products at the CSS sample against the 64 px one; its
  second argument is a `triage_corpus` run of the 64 px sample (`measure_run4.json`, not kept).
