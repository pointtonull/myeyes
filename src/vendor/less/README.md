# less.js (vendored)

`less.min.js` is the browser build of [less.js](https://lesscss.org) v4.9.1
(`node_modules/less/dist/less.min.js`, same version as the devDependency),
Copyright (c) 2009-2026 Alexis Sellier and contributors, Apache-2.0 (see `LICENSE`),
**with five small edits**. It is generated, not hand-edited:

```
node tools/vendor-less.mjs          # rewrite this file from node_modules/less
node tools/vendor-less.mjs --check  # fail if it differs (run by tests/unit/utils/less-vendor.tests.ts)
```

MyEyes! loads it on demand in the background page to compile LESS community
styles for AI Enhance (`src/background/less-compiler.ts`). Inline JavaScript in
LESS stays disabled; imports go through an allowlist (`src/utils/less-imports.ts`).

## The edits

They remove the only places where less.js evaluates a string as code or writes
`innerHTML`, which `web-ext lint` reports (DANGEROUS_EVAL, UNSAFE_VAR_ASSIGNMENT)
and Mozilla's reviewers would ask about. None is reachable from the way MyEyes!
calls `less.render`, except `@plugin`, which upstream runs as code even with
`javascriptEnabled: false` and which now fails like any other LESS error.

| # | Upstream | Now |
|---|----------|-----|
| 1 | `new Function("a","throw new Error()")` (line-offset probe in `LessError`, only for eval'd code) | `function(){}` |
| 2 | ``new Function(`return (${e})`)`` (inline JavaScript) | a function that throws |
| 3 | `new Function("module","require",…,e)` (`@plugin "x.js"` runs the fetched file) | a function that throws |
| 4 | `a.innerHTML=u` (in-page error overlay of `<link rel=stylesheet/less>` processing) | `a.textContent=u` |
| 5 | `i.innerHTML=t.css` (result of `<style type="text/less">` processing) | `i.textContent=t.css` |

The script requires each edit to match exactly once, so a less.js upgrade that
moves one fails instead of quietly shipping eval again.

| | sha256 |
|---|---|
| upstream `dist/less.min.js` 4.9.1 | `4283b275378371c38b8dc1cc1d2d683947b441aa875e1d9716e922e2cff34977` |
| this file | `fa6de46b8f02398a24e9eb3bcf894db9cbb81d7f1d220cb37e7faffa776f5396` |

The release build (`tasks/code-style.js`) leaves `vendor/` alone, so the file in
the package is byte-identical to this one.

## To update

`npm install less@<new>`, run `node tools/vendor-less.mjs`, copy the two hashes
printed above into this file, bump the version at the top, run `npm test` and
`web-ext lint` on a release build.
