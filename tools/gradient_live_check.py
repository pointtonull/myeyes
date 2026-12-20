#!/usr/bin/env python3
"""Check what MyEyes! does with `currentColor` in gradients on a light page, in a real Firefox.

Launches a THROWAWAY headless Firefox (web-ext's temp profile, never your own) with the debug build and
loads one local test page. The page reads each element's painted `background-image`, lays every colour stop
over the themed page background and posts the luminance of the brightest one.

    python3 tools/gradient_live_check.py --build-dir /tmp/scratch/build/debug/firefox

The bug (Carlos, 2026-12-19, a ChatGPT chat): the header fade is `linear-gradient(to bottom, currentColor 24%,
color-mix(in oklab, currentColor 95%, transparent) 38%, ..., transparent)` on an element whose `color` is the
surface colour. The theme maps `color` as text, so white stays light and the fade paints a bright band on the
dark page.

Must go dark (a fade from the element's colour to nothing is the surface showing through):
  chatgpt-header   the header fade, through a CSS variable, as ChatGPT writes it
  chatgpt-plain    ChatGPT's other shape: plain `currentColor` stops, through a variable
  direct           the same kind of fade written straight in `background-image`
  shorthand        `background:`, running the other way (transparent first)
  inline           in a `style` attribute
Must stay the text's colour (there `currentColor` is ink):
  underline        `linear-gradient(currentColor, currentColor)`, the animated-link underline
  underline-mix    the same in a see-through `color-mix`
  divider          `transparent, currentColor, transparent`
  shimmer          `currentColor, transparent, currentColor`
  clip-text        a fade clipped to the text (`background-clip: text`)
  chevron          a diagonal hard edge, how selects draw their arrow
  highlighter      `transparent 60%, currentColor 60%`
  hairline         `currentColor 1px, transparent 1px`
  button-text      white `color: var(--surface)` text on a dark button: the variable as real text

Needs the debug build (`node tasks/cli.js build --debug --firefox`), the devDependency web-ext and Firefox.
Python standard library only. Exit 1 when any expectation fails.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from auto_live_check import FIREFOX_MAC, REPO  # noqa: E402
from control_live_check import run  # noqa: E402

DARK_MAX = 0.05  # relative luminance: the default dark page is about 0.01
INK_MIN = 0.4  # the themed text colour is about 0.79
TINT_MIN = 0.15  # the same at 60%

PAGE = """<!doctype html><meta charset=utf-8><title>gradient check</title>
<style>
:root{--surface:#fff;--ink:#0d0d0d}
body{margin:0;padding:24px;background:#fff;color:var(--ink);font:16px sans-serif}
.box{height:40px;width:420px;margin:8px 0}
.text-surface{color:var(--surface)}
.header-fade{--fade:linear-gradient(to bottom, currentColor 24%, color-mix(in oklab, currentColor 95%, transparent) 38%, color-mix(in oklab, currentColor 75%, transparent) 52%, color-mix(in oklab, currentColor 22%, transparent) 75%, color-mix(in oklab, currentColor 4%, transparent) 90%, transparent)}
.plain-fade{--fade:linear-gradient(to bottom,currentColor,currentColor 10%,currentColor 30%,currentColor 60%,transparent)}
.use-fade{background-image:var(--fade)}
.direct{background-image:linear-gradient(to bottom, currentColor, color-mix(in oklab, currentColor 40%, transparent) 50%, transparent)}
.shorthand{background:linear-gradient(to top, transparent, currentColor)}
.underline{background-image:linear-gradient(currentColor, currentColor);background-size:100% 2px;background-position:bottom;background-repeat:no-repeat}
.underline-mix{background-image:linear-gradient(color-mix(in oklab, currentColor 60%, transparent), color-mix(in oklab, currentColor 60%, transparent));background-size:100% 2px;background-position:bottom;background-repeat:no-repeat}
.divider{height:1px;background-image:linear-gradient(90deg, transparent, currentColor, transparent)}
.shimmer{background-image:linear-gradient(90deg, currentColor, transparent, currentColor)}
.clip-text{background-image:linear-gradient(to right, currentColor, transparent);background-clip:text;-webkit-text-fill-color:transparent}
.chevron{background-image:linear-gradient(45deg, transparent 50%, currentColor 50%)}
.highlighter{background-image:linear-gradient(transparent 60%, currentColor 60%)}
.hairline{background-image:linear-gradient(to top, currentColor 1px, transparent 1px)}
.button{background:#222;border:0;padding:8px 14px;font:inherit}
</style>
<div id=chatgpt-header class="box header-fade use-fade text-surface"></div>
<div id=chatgpt-plain class="box plain-fade use-fade text-surface"></div>
<div id=direct class="box direct text-surface"></div>
<div id=shorthand class="box shorthand text-surface"></div>
<div id=inline class="box text-surface" style="background-image:linear-gradient(currentColor, transparent)"></div>
<div id=underline class="box underline">An underlined link</div>
<div id=underline-mix class="box underline-mix">A soft underline</div>
<div id=divider class="box divider"></div>
<div id=shimmer class="box shimmer"></div>
<div id=clip-text class="box clip-text">Text painted by a fading gradient</div>
<div id=chevron class="box chevron"></div>
<div id=highlighter class="box highlighter">A highlighter stroke</div>
<div id=hairline class="box hairline">A one-pixel underline</div>
<button id=button-text class="button text-surface">White text on a dark button</button>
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
// the arguments of the gradient, cut at its own commas (not those inside color-mix or rgb)
const args = (image) => {
    const out = [''];
    let depth = 0;
    for (const ch of image.slice(image.indexOf('(') + 1, image.lastIndexOf(')'))) {
        depth += ch === '(' ? 1 : ch === ')' ? -1 : 0;
        if (ch === ',' && depth === 0) out.push(''); else out[out.length - 1] += ch;
    }
    return out.map((s) => s.trim());
};
const stops = (image, color) => args(image)
    .map((part) => part.includes('(') ? part.slice(0, part.lastIndexOf(')') + 1) : part.split(' ')[0])
    .map((part) => part.replace(/currentcolor/gi, color))
    .filter((part) => CSS.supports('color', part));
const facts = () => {
    const page = rgba(getComputedStyle(document.body).backgroundColor).slice(0, 3);
    const items = {};
    for (const el of document.querySelectorAll('[id]')) {
        const style = getComputedStyle(el);
        if (el.id === 'button-text') {
            items[el.id] = {brightest: lum(rgba(style.color)), css: style.color};
            continue;
        }
        const colors = stops(style.backgroundImage, style.color);
        items[el.id] = {
            brightest: colors.length ? Math.max(...colors.map((c) => lum(over(rgba(c), page)))) : null,
            css: style.backgroundImage,
        };
    }
    const header = getComputedStyle(document.getElementById('chatgpt-header'));
    return {
        themed: document.querySelectorAll('style.darkreader').length > 0, pageBg: page, items,
        rewritten: header.getPropertyValue('--darkreader-bgimg--fade').trim(),
    };
};
addEventListener('load', () => setTimeout(() => fetch('/report', {method: 'POST', body: JSON.stringify(facts())}), __SETTLE__));
</script>"""

DARK = ["chatgpt-header", "chatgpt-plain", "direct", "shorthand", "inline"]
INK = ["underline", "divider", "shimmer", "clip-text", "chevron", "highlighter", "hairline", "button-text"]
TINT = ["underline-mix"]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None)
    ap.add_argument("--timeout", type=int, default=90)
    ap.add_argument("--verbose", action="store_true", help="print each element's computed value")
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
    for case in DARK + INK + TINT:
        item = report["items"][case]
        brightest = item["brightest"]
        if case in DARK:
            want, ok = f"<= {DARK_MAX}", brightest is not None and brightest <= DARK_MAX
        else:
            floor = INK_MIN if case in INK else TINT_MIN
            want, ok = f">= {floor}", brightest is not None and brightest >= floor
        shown = "no gradient" if brightest is None else f"{brightest:.3f}"
        print(f"{'ok  ' if ok else 'FAIL'} {case:15} brightest stop {shown} (want {want})")
        if args.verbose or not ok:
            print(f"       {item['css']}")
        if not ok:
            failures.append(case)
    if args.verbose:
        print(f"rewritten --fade: {report['rewritten']}")
    print("PASS" if not failures else f"FAIL: {', '.join(failures)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
