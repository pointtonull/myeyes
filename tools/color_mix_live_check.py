#!/usr/bin/env python3
"""Check what MyEyes! does with `color-mix()` outside gradients, in a real Firefox.

Launches a THROWAWAY headless Firefox (web-ext's temp profile, never your own) with the debug build and
loads one local test page. The page reads each element's painted colour and posts its alpha and the
luminance it has over the themed page background.

    python3 tools/color_mix_live_check.py --build-dir /tmp/scratch/build/debug/firefox

The colour parser draws what it cannot read itself on a detached 1x1 canvas. Two things went wrong there:
the canvas kept the previous colour, so a see-through colour came back composited over it (60% over a 40%
one: alpha 0.76), and `currentColor` is black on a detached canvas, so a light tint of the text turned dark.

Must keep their own alpha:
  alpha-first, alpha-second   a 40% `oklab()`, then a 60% `color-mix()`
  alpha-after-solid           a 30% `color-mix()` parsed right after an opaque `oklab()`
Must stay a tint of the (light) text colour (`color-mix()` of `currentColor`):
  tint-bg, tint-border, tint-shadow, tint-var (through a custom property), tint-text

Needs the debug build (`node tasks/cli.js build --debug --firefox`), the devDependency web-ext and Firefox.
Python standard library only. Exit 1 when any expectation fails.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from auto_live_check import FIREFOX_MAC, REPO  # noqa: E402
from control_live_check import run  # noqa: E402

TINT_MIN = 0.15  # relative luminance: the themed text colour (about 0.79) at 60% over the dark page
ALPHA_TOLERANCE = 0.02

PAGE = """<!doctype html><meta charset=utf-8><title>color-mix check</title>
<style>
body{margin:0;padding:24px;background:#fff;color:#0d0d0d;font:16px sans-serif}
.box{height:30px;width:420px;margin:8px 0}
#alpha-first{background-color:oklab(0.6 0 0 / 0.4)}
#alpha-second{background-color:color-mix(in srgb, red 60%, transparent)}
#solid{background-color:oklab(0.9 0 0)}
#alpha-after-solid{background-color:color-mix(in srgb, blue 30%, transparent)}
#tint-bg{background-color:color-mix(in oklab, currentColor 60%, transparent)}
#tint-border{border-top:6px solid;border-color:color-mix(in oklab, currentColor 60%, transparent)}
#tint-shadow{box-shadow:0 0 0 4px color-mix(in oklab, currentColor 60%, transparent)}
#tint-var{--hover:color-mix(in oklab, currentColor 60%, transparent);background-color:var(--hover)}
#tint-text{color:color-mix(in oklab, currentColor 60%, transparent)}
</style>
<div id=alpha-first class=box></div>
<div id=alpha-second class=box></div>
<div id=solid class=box></div>
<div id=alpha-after-solid class=box></div>
<div id=tint-bg class=box></div>
<div id=tint-border class=box></div>
<div id=tint-shadow class=box></div>
<div id=tint-var class=box></div>
<div id=tint-text class=box>Text at 60% of the inherited colour</div>
<script>
const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
const ctx = canvas.getContext('2d', {willReadFrequently: true});
// The canvas parses the colour itself. No probe element: the extension styles whatever is added to the page.
const rgba = (css) => {
    ctx.fillStyle = '#010203'; ctx.fillStyle = css;
    if (ctx.fillStyle === '#010203') throw new Error('the canvas cannot parse ' + css);
    ctx.clearRect(0, 0, 1, 1); ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
};
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const over = ([r, g, b, a], under) => [r, g, b].map((v, i) => v * a / 255 + under[i] * (1 - a / 255));
const painted = (el) => {
    const style = getComputedStyle(el);
    if (el.id === 'tint-border') return style.borderTopColor;
    if (el.id === 'tint-shadow') return style.boxShadow.slice(0, style.boxShadow.lastIndexOf(')') + 1);
    return el.id === 'tint-text' ? style.color : style.backgroundColor;
};
const facts = () => {
    const page = rgba(getComputedStyle(document.body).backgroundColor).slice(0, 3);
    const items = {};
    for (const el of document.querySelectorAll('[id]')) {
        const css = painted(el);
        const color = rgba(css);
        items[el.id] = {alpha: color[3] / 255, luminance: lum(over(color, page)), css};
    }
    return {themed: document.querySelectorAll('style.darkreader').length > 0, pageBg: page, items};
};
addEventListener('load', () => setTimeout(() => fetch('/report', {method: 'POST', body: JSON.stringify(facts())}), __SETTLE__));
</script>"""

ALPHA = {"alpha-first": 0.4, "alpha-second": 0.6, "alpha-after-solid": 0.3}
TINT = ["tint-bg", "tint-border", "tint-shadow", "tint-var", "tint-text"]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None)
    ap.add_argument("--timeout", type=int, default=90)
    args = ap.parse_args()
    if not (args.build_dir / "manifest.json").exists() or not (REPO / "node_modules/.bin/web-ext").exists():
        print(f"need a debug build in {args.build_dir} and web-ext: npm install && node tasks/cli.js build --debug --firefox", file=sys.stderr)
        return 2
    report = run(args.build_dir, args.firefox, args.timeout, PAGE)
    if report is None:
        return 2
    print(f"themed {report['themed']}, page background {[round(v) for v in report['pageBg']]}")
    failures = []
    if not report["themed"]:
        failures.append("the extension did not theme the page")
    for case in [*ALPHA, *TINT]:
        item = report["items"][case]
        if case in ALPHA:
            shown, want = f"alpha {item['alpha']:.2f}", f"{ALPHA[case]:.2f}"
            ok = abs(item["alpha"] - ALPHA[case]) <= ALPHA_TOLERANCE
        else:
            shown, want = f"luminance {item['luminance']:.3f}", f">= {TINT_MIN}"
            ok = item["luminance"] >= TINT_MIN
        print(f"{'ok  ' if ok else 'FAIL'} {case:18} {shown} (want {want})  <- {item['css']}")
        if not ok:
            failures.append(case)
    print("PASS" if not failures else f"FAIL: {', '.join(failures)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
