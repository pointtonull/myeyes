#!/usr/bin/env python3
"""Run MyEyes!' AI Enhance for real, in a headless throwaway Firefox, on pages another extension darkened by inverting <html>.

Stylus dark themes such as "Dark Google Calendar" (userstyles.world 731) darken a page with
`html { filter: invert(90%) hue-rotate(180deg) !important }`. Computed styles do not show a filter, so
everything MyEyes! reads (the Auto probe, AI Enhance's offender and its virtual render) sees the
page's own colours: with the theme on, a dark page that the filter inverts is painted WHITE. This
reproduces that and runs the whole AI Enhance pipeline on it (screenshot, offender, fix, second
screenshot), then prints what was painted before and after.

    python3 tools/enhance_live_check.py                  # every case, exit 1 on any surprise
    python3 tools/enhance_live_check.py --case stylus-light

Cases (all with the Stylus-style rule above, injected at document start like Stylus does):
  stylus-light  white page: Auto themes it, the inversion turns the dark theme white
  stylus-dark   natively dark page (Google Calendar's own dark theme): Auto leaves it alone, the
                inversion turns it white
  recolour      control, no inversion: a colour-only dark style over a white page. It must NOT go white
                and AI Enhance has nothing to fix

How: a throwaway COPY of the build gets a harness script in its background page (the build itself is
never touched): it triggers AI Enhance when this script asks, forwards the background's log lines
and measures the painted page with `tabs.captureVisibleTab` (the mean luminance of the screenshot,
the metric AI Enhance judges with). Headless: nothing bright is ever shown.

Needs: a Firefox debug build (`node tasks/cli.js build --debug --firefox-mv2`, i.e. build/debug/firefox,
current with src/), the devDependency web-ext and Firefox itself. Python standard library only.
Reaches userstyles.world when AI Enhance looks for community fixes (that is part of the pipeline).
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from auto_live_check import FIREFOX_MAC, REPO, white_png  # noqa: E402
from live_check_teardown import teardown  # noqa: E402

# what Stylus' "Dark Google Calendar" does to every page it is on (see the docstring)
STYLUS_INVERT = (
    "html{-webkit-filter:invert(90%) hue-rotate(180deg)!important;filter:invert(90%) hue-rotate(180deg)!important;"
    "background:rgb(25,25,25)!important}"
    "*:not([data-date]):before,img{filter:invert(100%) hue-rotate(180deg) brightness(1.1) contrast(105%)!important}"
)
# a dark colour scheme that paints with colours only
STYLUS_RECOLOUR = "html,body{background:#181a1b!important;color:#e8e6e3!important}.cols div{border-color:#555!important}"

SETTLE_MS = 4500  # after `load`: the theme is on and the Auto re-check (1 s after load) has run

BASE_CSS = """
body{margin:0;padding:24px;font:16px sans-serif;min-height:100vh}
.cols{display:grid;grid-template-columns:repeat(7,1fr);height:70vh;margin-top:24px}
.cols div{border-left:1px solid #888;padding:6px}
"""
COLS = "<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>"

PAGE = """<!doctype html><meta charset=utf-8>%(head)s<title>%(case)s</title>
<style>%(css)s %(body)s</style><style id=stylus>%(stylus)s</style>
<body><h1>%(title)s</h1>%(cols)s
<script>
const CASE = '%(case)s';
const facts = () => ({
    themed: document.querySelectorAll('style.darkreader').length > 0,
    rootFilter: getComputedStyle(document.documentElement).filter,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    fixSheet: (document.querySelector('style.darkreader--myeyes-fixes') || {}).textContent || '',
});
const post = (path, body) => fetch(path, {method: 'POST', body: JSON.stringify(body)});
addEventListener('load', () => setTimeout(async () => {
    await post('/ready', facts());
    const poll = setInterval(async () => {
        if ((await (await fetch('/phase')).text()) === 'after') {
            clearInterval(poll);
            post('/after', facts());
        }
    }, 300);
}, %(settle)d));
</script>"""

CASES = {
    "stylus-light": dict(body="body{background:#fff;color:#222}", stylus=STYLUS_INVERT, title="White page under a Stylus inversion theme"),
    "stylus-dark": dict(body="body{background:#131314;color:#e3e3e3}", stylus=STYLUS_INVERT, title="Natively dark page under a Stylus inversion theme"),
    "recolour": dict(body="body{background:#fff;color:#222}", stylus=STYLUS_RECOLOUR, title="White page under a colour-only dark style"),
    # MyEyes is locked off (the page is not themed), so Stylus' inversion already made it dark, except for a
    # banner that is dark on its own and so comes out bright. Cancelling the root filter would darken the
    # banner but turn the whole page white: AI Enhance must see that and keep nothing.
    "stylus-band": dict(
        head='<meta name="darkreader-lock">',
        body="body{background:#fff;color:#222}.band{background:#111;color:#eee;height:30vh;padding:12px}",
        cols=COLS + "<div class=band>A banner that is dark on its own</div>",
        stylus=STYLUS_INVERT,
        title="Page darkened by Stylus, with one banner that comes out bright",
        expect="unchanged",
    ),
}

# the harness script of the throwaway copy: runs in the background page, before the extension's own
HOOK = """
(() => {
    const BASE = 'http://127.0.0.1:__PORT__';
    const post = (path, body) => fetch(BASE + path, {method: 'POST', body: JSON.stringify(body)}).catch(() => {});
    for (const level of ['info', 'warn']) {
        const original = console[level].bind(console);
        console[level] = (...args) => {
            original(...args);
            post('/log', {level, text: args.map((a) => typeof a === 'string' ? a : JSON.stringify(a)).join(' ').slice(0, 600)});
        };
    }
    const linear = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    async function painted() {
        const [tab] = await new Promise((resolve) => chrome.tabs.query({active: true}, resolve));
        const url = await new Promise((resolve) => chrome.tabs.captureVisibleTab(tab.windowId, {format: 'png'}, resolve));
        if (!url) return {error: String(chrome.runtime.lastError && chrome.runtime.lastError.message)};
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const canvas = new OffscreenCanvas(64, 40);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, 64, 40);
        const data = ctx.getImageData(0, 0, 64, 40).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += 0.2126 * linear(data[i]) + 0.7152 * linear(data[i + 1]) + 0.0722 * linear(data[i + 2]);
        return {Y: sum / (data.length / 4)};
    }
    window.__harness = (enhance) => setInterval(async () => {
        const step = await fetch(BASE + '/trigger').then((r) => r.text()).catch(() => '');
        if (step === 'measure') post('/painted', await painted());
        else if (step === 'enhance') {
            try { await enhance(); } catch (err) { post('/log', {level: 'error', text: String(err)}); }
            post('/enhanced', {});
        }
    }, 400);
})();
"""

ANCHOR = "enhanceSite: _a.enhanceActiveTab,"


def patched_copy(build_dir: Path, port: int) -> Path:
    """A copy of the build whose background page can be driven and measured by this script."""
    out = Path(tempfile.mkdtemp(prefix="enhance-live-check-build-")) / "firefox"
    shutil.copytree(build_dir, out)
    bundle = out / "background/index.js"
    code = bundle.read_text()
    if ANCHOR not in code:
        raise SystemExit(f"cannot patch {bundle}: `{ANCHOR}` is gone (the build changed); update ANCHOR")
    bundle.write_text(code.replace(ANCHOR, "enhanceSite: (window.__harness(_a.enhanceActiveTab), _a.enhanceActiveTab),", 1))
    (out / "background/harness.js").write_text(HOOK.replace("__PORT__", str(port)))
    html = out / "background/index.html"
    text = html.read_text()
    if "<script" not in text:
        raise SystemExit(f"cannot patch {html}: no script tag")
    html.write_text(text.replace("<script", '<script src="harness.js"></script><script', 1))
    return out


def run_case(case: str, build_dir: Path, firefox: str | None, timeout: int) -> dict:
    spec = CASES[case]
    page = (PAGE % {"case": case, "css": BASE_CSS, "cols": COLS, "settle": SETTLE_MS, "head": "", **spec}).encode()
    state = {"phase": "wait", "steps": ["measure", "enhance", "measure"], "ready": False}
    report: dict = {"logs": [], "painted": []}
    done = threading.Event()
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            del format, args

        def reply(self, body: bytes, kind: str = "text/plain"):
            self.send_response(200)
            self.send_header("Content-Type", kind + "; charset=utf-8" if kind.startswith("text") else kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            with lock:
                if self.path == "/":
                    return self.reply(page, "text/html")
                if self.path.startswith("/white.png"):
                    return self.reply(white_png(), "image/png")
                if self.path == "/phase":
                    return self.reply(state["phase"].encode())
                if self.path == "/trigger":
                    step = state["steps"][0] if state["ready"] and state["steps"] and state["phase"] != "busy" else ""
                    if step:
                        state["phase"] = "busy"
                    return self.reply(step.encode())
            self.reply(b"")

        def do_POST(self):
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            with lock:
                if self.path == "/ready":
                    report["before"] = data
                    state["ready"] = True
                elif self.path == "/log":
                    report["logs"].append(f"{data.get('level')}: {data.get('text')}")
                elif self.path == "/painted":
                    report["painted"].append(data)
                    state["steps"].pop(0)
                    state["phase"] = "after" if not state["steps"] else "wait"
                elif self.path == "/enhanced":
                    state["steps"].pop(0)
                    state["phase"] = "wait"
                elif self.path == "/after":
                    report["after"] = data
                    done.set()
            self.reply(b"ok")

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    port = server.server_address[1]
    build = patched_copy(build_dir, port)
    cmd = [str(REPO / "node_modules/.bin/web-ext"), "run", "--source-dir", str(build), "--start-url", f"http://127.0.0.1:{port}/",
           "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery"]
    if firefox:
        cmd += ["--firefox", firefox]
    log_path = Path(tempfile.mkdtemp(prefix="enhance-live-check-")) / "web-ext.log"
    with open(log_path, "w") as log:
        proc = subprocess.Popen(cmd, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
                                env={**os.environ, "PATH": "/opt/homebrew/bin:" + os.environ.get("PATH", "")})
        try:
            ok = done.wait(timeout)
        finally:
            teardown(proc, port)  # web-ext, any Firefox that escaped it, its profile
            server.shutdown()
            shutil.rmtree(build.parent, ignore_errors=True)
    if not ok:
        print(f"[{case}] no complete report within {timeout} s (steps left {state['steps']}): see {log_path}", file=sys.stderr)
        report["incomplete"] = True
    return report


def fmt(y: dict | None) -> str:
    return "n/a" if not y else y.get("error") or f"{y['Y']:.3f}"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--case", choices=sorted(CASES), action="append", help="case to run (repeatable; default: all)")
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None)
    ap.add_argument("--timeout", type=int, default=120)
    ap.add_argument("--verbose", action="store_true", help="print every background log line")
    args = ap.parse_args()
    if not (args.build_dir / "manifest.json").exists() or not (REPO / "node_modules/.bin/web-ext").exists():
        print(f"need a debug build in {args.build_dir} and web-ext: npm install && node tasks/cli.js build --debug --firefox-mv2", file=sys.stderr)
        return 2

    failures = 0
    for case in args.case or list(CASES):
        report = run_case(case, args.build_dir, args.firefox, args.timeout)
        before, after = report.get("before", {}), report.get("after", {})
        painted = report["painted"] + [None, None]
        y_before, y_after = painted[0], painted[1]
        print(f"[{case}] themed {before.get('themed')}, root filter '{before.get('rootFilter')}', body {before.get('bodyBg')}")
        print(f"[{case}]   painted brightness before AI Enhance {fmt(y_before)}, after {fmt(y_after)}; "
              f"root filter after '{after.get('rootFilter')}'; fix sheet: {after.get('fixSheet', '').strip()[:160] or 'none'}")
        for line in report["logs"]:
            if args.verbose or "AI Enhance" in line:
                print(f"[{case}]   log {line[:240]}")
        complete = not report.get("incomplete") and y_after and "Y" in y_after
        if CASES[case].get("expect") == "unchanged":
            # contract: a fix that would repaint the whole page brighter is reverted, the page stays as it was
            ok = complete and y_before and "Y" in y_before and y_after["Y"] <= y_before["Y"] + 0.05 and "filter: none" not in after.get("fixSheet", "")
            claim = "expected the page no brighter than before and no filter fix kept"
        else:
            # contract: whatever the page was, AI Enhance must leave it dark (or never have found glare)
            ok = complete and y_after["Y"] < 0.2
            claim = "expected a page painted dark ( < 0.2 ) after AI Enhance"
        failures += not ok
        print(f"[{case}] {'ok' if ok else 'WRONG'}: {claim}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
