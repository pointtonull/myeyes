#!/usr/bin/env python3
"""Check that MyEyes! themes `@layer`, `@supports` and `@container` rules in a shadow root's adopted sheets, in a real Firefox.

Launches a THROWAWAY headless Firefox (web-ext's temp profile, never your own) with the debug build and
loads one local test page. A custom element keeps its styles in constructed stylesheets
(`shadowRoot.adoptedStyleSheets`), as Lit does, and the page reports the text colour of each probe.

    python3 tools/adopted_layers_live_check.py --build-dir /tmp/scratch/build/debug/firefox

Why a live check: in Firefox the engine reads adopted sheets through `wrappedJSObject`, so their rules are
the page's objects and `rule instanceof CSSLayerBlockRule` (the content script's class) is false. The rules
were then never themed. skills.google's Material Web text fields (`md-outlined-field` keeps everything in
`@layer styles`) kept #1f1f1f text on the themed dark page, so the Day and Year pickers were unreadable.
A karma test cannot see this: its engine runs in the page's own realm, where `instanceof` works.

Every probe is text of #1f1f1f on a light page, which the theme must lighten:
  plain       an adopted sheet with no at-rule (always worked)
  layer       the colour behind `@layer`, and through a custom property set in `:host` inside the layer
  supports    behind `@supports`
  container   behind `@container`
  document    a `<style>` of the page with `@layer` (always worked)

Needs the debug build (`node tasks/cli.js build --debug --firefox`), the devDependency web-ext and Firefox.
Python standard library only. Exit 1 when any probe stays dark.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from auto_live_check import FIREFOX_MAC, REPO  # noqa: E402
from control_live_check import run  # noqa: E402

LIGHT_MIN = 0.3  # relative luminance: #1f1f1f is 0.014, the themed text about 0.65

PAGE = """<!doctype html><meta charset=utf-8><title>adopted sheets check</title>
<style>
body{margin:0;padding:24px;background:#fff;color:#1f1f1f;font:16px sans-serif}
@layer page { #document { color: #1f1f1f } }
</style>
<p id=document>@layer in a style of the page</p>
<script>
class Probe extends HTMLElement {
    constructor() {
        super();
        const root = this.attachShadow({mode: 'open'});
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`
            .plain { color: #1f1f1f }
            @layer styles { :host { --probe-color: #1f1f1f } .layer { color: var(--probe-color) } }
            @supports (display: flex) { .supports { color: #1f1f1f } }
            @container (min-width: 10px) { .container { color: #1f1f1f } }
            .wrap { container-type: inline-size }
        `);
        root.adoptedStyleSheets = [sheet];
        root.innerHTML = `<p class=plain id=plain>no at-rule</p><p class=layer id=layer>@layer</p>
            <p class=supports id=supports>@supports</p><div class=wrap><p class=container id=container>@container</p></div>`;
    }
}
customElements.define('probe-element', Probe);
document.body.append(document.createElement('probe-element'));
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (css) => { const [r, g, b] = css.match(/[\\d.]+/g).map(Number); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
const facts = () => {
    const root = document.querySelector('probe-element').shadowRoot;
    const items = {};
    for (const el of [document.getElementById('document'), ...root.querySelectorAll('[id]')]) {
        const css = getComputedStyle(el).color;
        items[el.id] = {css, luminance: lum(css)};
    }
    return {themed: document.querySelectorAll('style.darkreader').length > 0, items};
};
addEventListener('load', () => setTimeout(() => fetch('/report', {method: 'POST', body: JSON.stringify(facts())}), __SETTLE__));
</script>"""

PROBES = ["document", "plain", "layer", "supports", "container"]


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
    print(f"themed {report['themed']}")
    failures = []
    if not report["themed"]:
        failures.append("the extension did not theme the page")
    for probe in PROBES:
        item = report["items"][probe]
        ok = item["luminance"] >= LIGHT_MIN
        print(f"{'ok  ' if ok else 'FAIL'} {probe:10} luminance {item['luminance']:.3f} (want >= {LIGHT_MIN})  <- {item['css']}")
        if not ok:
            failures.append(probe)
    print("PASS" if not failures else f"FAIL: {', '.join(failures)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
