#!/usr/bin/env python3
"""Check that MyEyes! keeps a checked control's fill visible on the dark page, in a real Firefox.

Launches a THROWAWAY headless Firefox (web-ext's temp profile, never your own) with the debug build and
loads one local test page. The page measures, from inside the browser, the contrast between each test
element's painted background and the themed page background, and posts the numbers back.

    python3 tools/control_live_check.py --build-dir /tmp/scratch/build/debug/firefox

The bug (Carlos, 2026-12-16, an Ashby job application): a custom radio draws its dot with
`._checked ._circle { background-color: var(--colorPrimary600) }`, a very dark navy (#020A47). The dark
background mapping keeps dark colours dark, so on the dark page the dot (#020839) sat on #181a1b at about
1.05:1 while the ring around it was lifted by the border mapping and stayed visible: dark over dark.
WCAG 1.4.11 asks 3:1 for the parts of a control that show its state.

Must be lifted to 3:1 or more (a checked-state fill is a mark, see modifyCheckedFill in modify-colors.ts):
  ashby-dot        the real Ashby shape: CSS-module class `_checked_xxx ._circle_xxx`, colour from a variable
  ashby-dot-late   the same, the class added 1.5 s after the theme is on (the user clicks)
  input-checked    `input:checked + .dot` with a plain colour (no variable)
  aria-checked     `[aria-checked="true"] .dot`
  checkbox-fill    a checked box filled with the brand colour, white tick drawn on top: the tick must stay
                   readable on the lifted fill (white on it >= 3:1)
Must NOT be lifted (they are surfaces or neutrals, not marks):
  navy-panel       an unchecked dark navy panel: big surfaces stay as dark as the engine makes them
  white-segment    `input:checked + label { background: #fff }`: a neutral fill must not become a grey slab
  unchecked-dot    `:not(:checked)` selectors are not checked states

Needs the debug build (`node tasks/cli.js build --debug --firefox`), the devDependency web-ext and Firefox.
Python standard library only. Exit 1 when any expectation fails.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from auto_live_check import FIREFOX_MAC, REPO  # noqa: E402
from live_check_teardown import teardown  # noqa: E402

SETTLE_MS = 3500  # after `load`: the theme is on
LIFT_MIN = 3.0  # WCAG 1.4.11
KEEP_MAX = 1.6  # a surface or neutral stays about as dark as the page
TICK_MIN = 3.0

PAGE = """<!doctype html><meta charset=utf-8><title>control check</title>
<style>
:root{--colorPrimary600:#020A47;--colorNeutral600:#7d8699;--colorNeutral000:#fff}
body{margin:0;padding:24px;background:#fff;color:#1b1b1b;font:16px sans-serif}
p{margin:12px 0;display:flex;align-items:center;gap:10px}
/* Ashby's radio: a 24px bordered container holding a 12px circle; the real input is an invisible overlay */
._container_132c8_28{position:relative;box-sizing:border-box;width:24px;height:24px;border:2px solid var(--colorNeutral600);
  border-radius:50%;background-color:var(--colorNeutral000);display:inline-flex;align-items:center;justify-content:center}
._circle_132c8_77{width:12px;height:12px;border-radius:12px;background-color:transparent}
._checked_132c8_90 ._circle_132c8_77{background-color:var(--colorPrimary600)}
._container_132c8_28 input{position:absolute;inset:0;margin:0;opacity:0}
/* a plain radio: real input, painted sibling */
.ring{box-sizing:border-box;width:24px;height:24px;border:2px solid #555;border-radius:50%;display:inline-flex;align-items:center;justify-content:center}
.dot{width:12px;height:12px;border-radius:50%;background:transparent}
input:checked + .ring .dot{background-color:#020a47}
[aria-checked="true"] .dot{background-color:#0b0778}
input:not(:checked) + .ring .dot{background-color:#020a47}
/* a checkbox filled with the brand colour when checked, a white tick on top */
.box{box-sizing:border-box;width:22px;height:22px;border:2px solid #0b0778;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:14px}
input:checked + .box{background-color:#0b0778}
/* negatives */
.hero{background:#020a47;color:#fff;padding:14px 18px;width:260px}
input:checked + .seg{background-color:#fff;border:1px solid #ccc;padding:4px 12px}
</style>
<p id=ashby-dot><span class="_container_132c8_28 _checked_132c8_90"><span class=_circle_132c8_77></span><input type=radio checked></span> Confirm - I am in one of the listed countries</p>
<p id=ashby-dot-late><span class="_container_132c8_28"><span class=_circle_132c8_77></span><input type=radio></span> Confirmed a moment later</p>
<p id=input-checked><input type=radio checked hidden><span class=ring><span class=dot></span></span> input:checked</p>
<p id=aria-checked><span role=radio aria-checked=true class=ring><span class=dot></span></span> aria-checked</p>
<p id=checkbox-fill><input type=checkbox checked hidden><span class=box>&#10003;</span> checkbox</p>
<p id=unchecked-dot><input type=radio hidden><span class=ring><span class=dot></span></span> unchecked, :not(:checked) rule</p>
<p id=white-segment><input type=radio checked hidden><span class=seg>Selected segment</span></p>
<div id=navy-panel class=hero>A navy panel that is not a control</div>
<script>
const px = (css) => {
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const x = c.getContext('2d', {willReadFrequently: true});
    x.fillStyle = css; x.fillRect(0, 0, 1, 1);
    return Array.from(x.getImageData(0, 0, 1, 1).data);
};
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };
const target = {
    'ashby-dot': '._circle_132c8_77', 'ashby-dot-late': '._circle_132c8_77', 'input-checked': '.dot', 'aria-checked': '.dot',
    'checkbox-fill': '.box', 'unchecked-dot': '.dot', 'white-segment': '.seg', 'navy-panel': null,
};
const facts = () => {
    const page = px(getComputedStyle(document.body).backgroundColor);
    const out = {themed: document.querySelectorAll('style.darkreader').length > 0, pageBg: page, items: {}};
    for (const [id, sel] of Object.entries(target)) {
        const root = document.getElementById(id);
        const el = sel ? root.querySelector(sel) : root;
        const css = getComputedStyle(el).backgroundColor;
        const bg = px(css);
        const item = {css, bg, transparent: bg[3] === 0, contrast: bg[3] === 0 ? 1 : ratio(bg, page)};
        if (id === 'checkbox-fill') item.tick = ratio(px(getComputedStyle(el).color), bg);
        out.items[id] = item;
    }
    return out;
};
addEventListener('load', () => setTimeout(() => {
    document.querySelector('#ashby-dot-late span').classList.add('_checked_132c8_90');
    setTimeout(() => fetch('/report', {method: 'POST', body: JSON.stringify(facts())}), 1500);
}, __SETTLE__));
</script>"""

LIFT = ["ashby-dot", "ashby-dot-late", "input-checked", "aria-checked", "checkbox-fill"]
KEEP = ["navy-panel", "white-segment", "unchecked-dot"]


def run(build_dir: Path, firefox: str | None, timeout: int) -> dict | None:
    report: dict = {}
    got = threading.Event()
    page = PAGE.replace("__SETTLE__", str(SETTLE_MS)).encode()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            del format, args

        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            self.wfile.write(page)

        def do_POST(self):
            report.update(json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0)))))
            self.send_response(200)
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"ok")
            got.set()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    port = server.server_address[1]
    cmd = [str(REPO / "node_modules/.bin/web-ext"), "run", "--source-dir", str(build_dir), "--start-url", f"http://127.0.0.1:{port}/",
           "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery"]
    if firefox:
        cmd += ["--firefox", firefox]
    log_path = Path(tempfile.mkdtemp(prefix="control-live-check-")) / "web-ext.log"
    with open(log_path, "w") as log:
        proc = subprocess.Popen(cmd, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
                                env={**os.environ, "PATH": "/opt/homebrew/bin:" + os.environ.get("PATH", "")})
        try:
            ok = got.wait(timeout)
        finally:
            teardown(proc, port)  # web-ext, any Firefox that escaped it, its profile
            server.shutdown()
    if not ok:
        print(f"no report within {timeout} s: see {log_path}", file=sys.stderr)
        return None
    return report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None)
    ap.add_argument("--timeout", type=int, default=90)
    args = ap.parse_args()
    if not (args.build_dir / "manifest.json").exists() or not (REPO / "node_modules/.bin/web-ext").exists():
        print(f"need a debug build in {args.build_dir} and web-ext: npm install && node tasks/cli.js build --debug --firefox", file=sys.stderr)
        return 2
    report = run(args.build_dir, args.firefox, args.timeout)
    if report is None:
        return 2
    print(f"themed {report['themed']}, page background rgb{tuple(report['pageBg'][:3])}")
    failures = []
    if not report["themed"]:
        failures.append("the extension did not theme the page")
    for case in LIFT + KEEP:
        item = report["items"][case]
        want = f">= {LIFT_MIN}" if case in LIFT else f"<= {KEEP_MAX}"
        ok = item["contrast"] >= LIFT_MIN if case in LIFT else item["contrast"] <= KEEP_MAX
        extra = ""
        if "tick" in item:
            extra = f", white tick on it {item['tick']:.2f}:1"
            ok = ok and item["tick"] >= TICK_MIN
        print(f"{'ok  ' if ok else 'FAIL'} {case:15} contrast {item['contrast']:.2f}:1 (want {want}){extra}  <- {item['css']}")
        if not ok:
            failures.append(case)
    print("PASS" if not failures else f"FAIL: {', '.join(failures)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
