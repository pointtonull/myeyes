#!/usr/bin/env python3
"""Check what MyEyes!' Auto mode does to light and already-dark pages, in a real Firefox.

Launches a THROWAWAY headless Firefox (web-ext's temp profile, never your own) with the debug
build and loads one local test page per run; the page reports from inside the browser whether
the extension's theme sheets were ever on it and are still on it a few seconds after load.

    python3 tools/auto_live_check.py                 # every case, exit 1 on any surprise
    python3 tools/auto_live_check.py --case chips    # one case

Cases (what Auto must do, see utils/brightness-effect.ts):
  light    white page                                   -> themed
  header   white page with a dark header band           -> themed
  chips    natively dark page with pastel event chips   -> left alone. The chips sit under the
           old 16-point detector's sample points (`oldDetectorSaysLight` shows it would have
           said "light" and darkened the page a second time)
  late     white loading shell that turns dark after the DOM is ready, chips included
           -> left alone (the re-check after load sees the finished page)

Needs: a Firefox debug build (`node tasks/cli.js build --debug --firefox-mv2`, i.e.
build/debug/firefox), the devDependency web-ext (`npm install`) and Firefox itself. Python
standard library only. Nothing bright is shown anywhere: it is headless.
"""
import argparse
import json
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FIREFOX_MAC = "/Applications/Firefox.app/Contents/MacOS/firefox"

# the page reports this long after `load`: the re-check runs 1 s after load, plus slack
SETTLE_MS = 5000

SCRIPT = """
const themeSheets = () => [...document.querySelectorAll('style')].filter((s) => s.classList.contains('darkreader')).length;
const t0 = performance.now();
let seenThemed = false;

// the old detector's sampling (inject/detector.ts hasBuiltInDarkTheme before this change): the
// first light sampled point says "light". Only meaningful once the theme's sheets are gone.
const sampleGrid = () => {
    const w = innerWidth, h = innerHeight;
    const sx = Math.floor(w / Math.min(4, Math.ceil(w / 256)));
    const sy = Math.floor(h / Math.min(4, Math.ceil(h / 256)));
    const pts = [];
    for (let y = Math.floor(sy / 2); y < h; y += sy) for (let x = Math.floor(sx / 2); x < w; x += sx) pts.push([x, y]);
    return pts;
};
const rgba = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return {r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1}; };
const lightness = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
const oldDetectorSaysLight = () => {
    const seen = new Set();
    for (const [x, y] of sampleGrid()) {
        const el = document.elementFromPoint(x, y);
        if (!el || seen.has(el) || el.tagName === 'IMG') continue;
        seen.add(el);
        const s = getComputedStyle(el);
        const bg = rgba(s.backgroundColor);
        if (bg.a === 1) { if (lightness(bg) > 0.6) return true; }
        else if (lightness(rgba(s.color)) < 0.4) return true;
    }
    return false;
};

// pastel event chips centred on the old detector's sample points
const addChips = () => {
    for (const [x, y] of sampleGrid().slice(0, 6)) {
        const chip = document.createElement('div');
        chip.className = 'chip';
        chip.style.cssText = `left:${x - 45}px;top:${y - 14}px`;
        chip.textContent = 'Event';
        document.body.appendChild(chip);
    }
};

const poll = setInterval(() => { if (themeSheets()) seenThemed = true; }, 100);
addEventListener('load', () => setTimeout(() => {
    clearInterval(poll);
    const finalThemed = themeSheets() > 0;
    fetch('/report', {method: 'POST', body: JSON.stringify({
        case: CASE, seenThemed, finalThemed,
        oldDetectorSaysLight: finalThemed ? null : oldDetectorSaysLight(),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        wasEnabledForHost: (() => { try { return sessionStorage.getItem('__darkreader__wasEnabledForHost'); } catch (e) { return null; } })(),
        viewport: [innerWidth, innerHeight],
    })});
}, %(settle)d));
"""

BASE_CSS = """
body{margin:0;padding:24px;font:16px sans-serif;min-height:100vh}
.chip{position:absolute;width:90px;height:28px;border-radius:6px;background:#a8c7fa;color:#041e49;
      font:13px/28px sans-serif;text-align:center}
.cols{display:grid;grid-template-columns:repeat(7,1fr);gap:0;height:70vh;margin-top:24px}
.cols div{border-left:1px solid #444;padding:6px}
"""

PAGES = {
    "light": """<!doctype html><meta charset=utf-8><title>light</title>
<style>%(css)s body{background:#fff;color:#222}</style>
<body><h1>Plain white page</h1><p>Lots of white.</p><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'light'; %(script)s</script>""",
    "header": """<!doctype html><meta charset=utf-8><title>header</title>
<style>%(css)s body{background:#fafafa;color:#222;padding:0}
header{background:#131314;color:#e3e3e3;padding:16px 24px}main{padding:24px}</style>
<body><header>Dark header band</header><main><p>The rest of the page is white.</p><div class=cols><div>A</div><div>B</div><div>C</div><div>D</div><div>E</div><div>F</div><div>G</div></div></main>
<script>const CASE = 'header'; %(script)s</script>""",
    "chips": """<!doctype html><meta charset=utf-8><title>chips</title>
<style>%(css)s body{background:#131314;color:#e3e3e3}</style>
<body><h1>Natively dark, calendar-like</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'chips'; %(script)s addChips();</script>""",
    "late": """<!doctype html><meta charset=utf-8><title>late</title>
<style>%(css)s body{background:#fff;color:#222} body.dark{background:#131314;color:#e3e3e3}</style>
<body><h1>Loading shell, then dark</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'late'; %(script)s
addEventListener('DOMContentLoaded', () => setTimeout(() => { document.body.classList.add('dark'); addChips(); }, 400));</script>""",
}

EXPECT_THEMED = {"light": True, "header": True, "chips": False, "late": False}


def page_for(case: str) -> str:
    script = SCRIPT % {"settle": SETTLE_MS}
    return PAGES[case] % {"css": BASE_CSS, "script": script}


def run_case(case: str, build_dir: Path, firefox: str | None, timeout: int) -> dict | None:
    report: dict = {}
    got = threading.Event()
    page = page_for(case)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            del format, args  # silence the per-request log

        def do_GET(self):
            body = page.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            report.update(json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0)))))
            self.send_response(200)
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"ok")
            got.set()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/"

    cmd = [str(REPO / "node_modules/.bin/web-ext"), "run", "--source-dir", str(build_dir), "--start-url", url,
           "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery"]
    if firefox:
        cmd += ["--firefox", firefox]
    log_path = Path(tempfile.mkdtemp(prefix="auto-live-check-")) / "web-ext.log"
    with open(log_path, "w") as log:
        # its own process group, so one signal takes down web-ext and the Firefox it started
        proc = subprocess.Popen(cmd, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
                                env={**os.environ, "PATH": "/opt/homebrew/bin:" + os.environ.get("PATH", "")})
        try:
            ok = got.wait(timeout)
        finally:
            os.killpg(proc.pid, signal.SIGTERM)
            time.sleep(1)
            server.shutdown()
    if not ok:
        print(f"[{case}] no report within {timeout} s: see {log_path}", file=sys.stderr)
        return None
    return report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--case", choices=sorted(PAGES), action="append", help="case to run (repeatable; default: all)")
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None, help="Firefox binary (default: web-ext's own lookup)")
    ap.add_argument("--timeout", type=int, default=90, help="seconds to wait for each report")
    args = ap.parse_args()

    if not (args.build_dir / "manifest.json").exists() or not (REPO / "node_modules/.bin/web-ext").exists():
        print(f"need a debug build in {args.build_dir} and web-ext: npm install && node tasks/cli.js build --debug --firefox-mv2", file=sys.stderr)
        return 2

    failures = 0
    for case in args.case or list(PAGES):
        report = run_case(case, args.build_dir, args.firefox, args.timeout)
        if report is None:
            failures += 1
            continue
        want = EXPECT_THEMED[case]
        verdict = "ok" if report["finalThemed"] == want else "WRONG"
        failures += verdict == "WRONG"
        print(f"[{case}] {verdict}: expected {'themed' if want else 'left alone'}; {json.dumps(report)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
