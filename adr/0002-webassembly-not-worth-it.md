# 0002. WebAssembly is not worth it; fix the JavaScript first

Status: accepted (2026-12-11)

## Context

The question: would WebAssembly make MyEyes! faster or lighter? Where does the time go?
(Each number below was measured on a synthetic input, so read it as "where the cost is", not
as a page-load figure.)

Three kinds of work run in the page (content script, `all_frames`, `document_start`):

- **Image analysis**: `src/inject/image-triage.ts` (a 64 px sample per `<img>`, up to 300 per
  page, 2 at a time) and `src/inject/dynamic-theme/image.ts` (a 32 px sample per CSS image).
  Each does `drawImage` + `getImageData`, then pure arithmetic over the pixels
  (`imageStats` in `src/utils/image-triage.ts`).
- **Brightness probe** (ADR 0001): `elementsFromPoint` + `getComputedStyle` over a 16×10 grid, then
  `compositeLayers` + `meanLuminance`.
- **Dynamic theme**: CSSOM walking, regexes and string rewriting of colours.

WebAssembly can only run arithmetic on bytes in its own memory. It cannot touch the DOM,
CSSOM, canvas or computed styles, so the browser-API part of each path stays JavaScript
whatever we do (Amdahl): the gain is capped by the share of pure arithmetic.

## Measurements

`tools/bench_triage/` builds the real `src/utils/*.ts` modules into one script, serves it from
localhost and posts the numbers back (`harness.js` explains the method; the raw results are
`results-2026-12-11-run*.json`). Firefox 162 (the main profile, MyEyes! active in it), a
background tab, three runs on a busy machine, so the figures are noisy. Per call, µs;
ranges are the three runs.

| per image | draw + getImageData | `imageStats` now | `imageStats`, plain JS rewrite |
|---|---|---|---|
| 64×64 photo-like | 166-332 | 1750-5170 | 366-663 (one 3170 outlier) |
| 64×64 flat | 147-382 | 1270-2800 | 365-684 |
| 32×32 photo-like | 81-147 | 485-870 | 132-166 |
| 32×32 flat | 83-132 | 400-500 | 114-202 |

- **Image path.** The arithmetic is 75-94% of the per-image main-thread time, so this is the
  one path where compute dominates. But the cause is the JavaScript, not JavaScript itself:
  `imageStats` does a `Map` update and builds a two-element array (plus an iterator) for every
  pixel. A rewrite with a typed-array histogram and no per-pixel allocation (in `harness.js`,
  `imageStatsFast`) returns identical statistics on all test buffers and is 2.5-8× faster in
  eleven of twelve comparisons (one 64×64 run was slower; the cause is unknown). After it the
  arithmetic is about 1-4× the browser's own draw/read cost. Each image is analysed in one
  synchronous block, so at the 300-image cap the current code is roughly 0.4-1.5 s of
  main-thread time per page, in blocks of 1-5 ms. This excludes the fetch and the decode,
  which are asynchronous.
- **Probe.** One pass took 22-28 ms warm (first pass 52-101 ms) on a 480-element page; the
  arithmetic (`compositeLayers` + `meanLuminance`) took 0.07-0.10 ms, **0.2-0.4%** of it. The
  cost is `elementsFromPoint` (14-22 ms for 160 calls). WebAssembly changes nothing here.
- **Dynamic theme.** Not benchmarked: it is string, regex and CSSOM work, and a string crossing
  the JS/WebAssembly boundary is copied each way, which costs more than the work.
- **Not measured: a WebAssembly build.** The wasm32 Rust target is not installed here and installing
  it was not asked for. Estimate only: on this kind of integer pixel loop a good JIT-compiled JS
  loop is usually within about 2× of WebAssembly, so beyond the JS rewrite it could save at
  most a few hundred µs per image, about 0.1 s at the 300-image cap.

## Lighter

- The package is 4.0 MB unpacked (1.2 MB xpi). The biggest parts are data and UI, not logic:
  `config/dynamic-theme-fixes.config` 842 KB (parsed in the background page only,
  `src/background/config-manager.ts`; a content script gets just the matching fix), the content
  script 457 KB, the background 354 KB, the popup 328 KB, three fonts ~300 KB, two mascot PNGs
  ~290 KB, `less.min.js` 159 KB. WebAssembly shrinks none of that. It would add a binary and
  its loader, to replace about 60 lines.
- `all_frames` is on, so a module would be compiled and instantiated in every frame, each
  with its own linear memory (64 KiB at least). That is more memory per page, not less.

## Constraints that come with WebAssembly

- **Page CSP.** A Chromium extensions thread reports `WebAssembly.instantiateStreaming()` in a
  content script failing on pages with a strict CSP (GitHub), and the answer is to run it in an
  extension page inside an iframe and talk by messages
  ([thread](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/JYs5MrWhGA8)). That
  thread does not state the cause outright, and I did not verify the Firefox behaviour; MDN's
  [CSP page](https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/Content_Security_Policy)
  is where `'wasm-unsafe-eval'` is documented.
- **Chrome MV3 CSP.** `extension_pages` is `script-src 'self'` today. A module needs
  `'wasm-unsafe-eval'` added, which widens a security-sensitive policy.
- **AMO review.** Mozilla's
  [source-code page](https://extensionworkshop.com/documentation/publish/source-code-submission/)
  asks for the source, the lockfile and exact commands that rebuild an identical package with
  open-source, locally runnable tools, and lists Node/npm as the reviewers' default. It says
  nothing about `.wasm`, so a Rust or C toolchain would be one more thing to document and for
  the reviewer to run, on a listing that is already on the slow manual path.

## Decision

Do not use WebAssembly. The one real cost (`imageStats`) is fixed in plain JavaScript first;
the probe and the dynamic theme are API-bound, where WebAssembly cannot help. The rewrite is
a task of its own, not part of this decision.

## Consequences

- No toolchain, no binary, no CSP change, no extra per-frame cost.
- The 300-image cap and the 2-at-a-time queue stay as they are. After the rewrite, check them
  against a real image-heavy page rather than the synthetic buffers here.
- The ideas in the TODO list that raise the per-image cost (a larger sample than 64 px) make
  the `imageStats` rewrite more necessary, not less.

## Revisit when

- The `imageStats` rewrite is in and a real page still shows image analysis as a cost
  (look at the time in `analyse()` on an image-heavy page): then build the wasm32 version
  and measure it, before deciding.
- Something heavy and arithmetic-only is added: per-pixel work on full-resolution images, or
  in-extension model inference. Then the share of arithmetic stops
  being small, and WebAssembly (or a worker with typed arrays first) is worth measuring.
- The probe cost matters in practice (22-28 ms a pass, up to four passes a page): fewer
  `elementsFromPoint` calls is the lever, at the price of ADR 0001's accuracy; WebAssembly is not.

## Update (2026-12-11, after the rewrite)

- The rewrite is in `src/utils/image-triage.ts` (`imageStats`: a typed-array histogram, no
  per-pixel allocation) and returns exactly the old statistics: the unit tests compare it with
  the old implementation, kept verbatim in `tests/unit/utils/image-triage.tests.ts`, on random
  and structured buffers of 13 shapes. The 2.5-8× above stands; it was measured on the harness
  copy (`imageStatsFast`), which is the same loop.
- The real module over a corpus of 101 real images (Firefox 162, throwaway profile, microsecond
  timers, warm mean of 29 calls): a 64 px sample takes a median of 69-72 µs in `imageStats`
  against 140 µs for `drawImage` + `getImageData`, so the arithmetic is about half of the
  per-image time now, not 75-94%. Those are warm calls, not the cold single calls of the table
  above: the two sets do not compare number by number.
- The exact-colour gate (ADR 0003) adds one sort of the sample's exact colours: median 147-152 µs
  at 64 px instead of 69-72, about +80 µs per image, 24 ms at the 300-image cap. Fine.
- **A larger sample is not the fix it looked like, and not a cost to plan for.** The TODO idea
  of sampling more than 64 px (consequence above) was measured and does not do what it was for
  (a larger sample does not make antialiased lettering flat enough, and makes lossless product
  shots look flatter): see ADR 0003. At 128 px `imageStats` costs a median of 279-297 µs (532-575
  µs with the sort), against 220-260 µs for the draw; `SAMPLE_SIDE` stays 64.

## Evidence

- `tools/bench_triage/` (run: `node make_bench.js <repo> <dir>`, `python3 server.py <port>`,
  open `bench.html`, then `python3 summarize.py results.json`).
- Node v26 sanity runs, same code: `imageStats` 70-540 µs, so Firefox ran it 3-16× slower than V8.
- The Chrome MV3 manifest: `src/manifest-chrome-mv3.json` (`content_security_policy`).
