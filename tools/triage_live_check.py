#!/usr/bin/env python3
"""Check MyEyes!' image triage in a real Firefox, without touching your own profile.

Launches a THROWAWAY headless Firefox (web-ext's temp profile) with the debug build, serves a
light page with the image under test plus a control (a same-origin black logo on transparency),
and lets the page report, from inside the browser, what the extension did to each image: the
`data-myeyes-image` verdict and the computed `filter`. A cross-origin image takes the same
fetch-through-the-background path as on a real site.

    python3 tools/triage_live_check.py                       # Gmail's header logo, rendered 109x40
    python3 tools/triage_live_check.py --expect invert       # exit 1 unless it is inverted
    python3 tools/triage_live_check.py --image https://example.org/logo.png --size 200x80 --expect none

Needs: a Firefox debug build (`npm run debug -- --firefox`, i.e. build/debug/firefox), the
devDependency web-ext (`npm install`) and Firefox itself. Python standard library only.

Reading the result: the control must say `invert`, else the harness is broken (the theme did not
run). A verdict of `null` means no treatment ("none"): the extension drops the attribute then, so
the page waits a few seconds after the control's verdict before it reports.
"""
import argparse
import json
import os
import signal
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FIREFOX_MAC = "/Applications/Firefox.app/Contents/MacOS/firefox"
GMAIL_LOGO = "https://ssl.gstatic.com/ui/v1/icons/mail/rfr/logo_gmail_lockup_default_2x_r7.png"

PAGE = """<!doctype html><meta charset=utf-8><title>triage live check</title>
<body style="background:#fff;color:#222;font:16px sans-serif;padding:24px">
<p>Image under test:</p>
<img id=subject src="%(image)s" width=%(width)d height=%(height)d>
<p>Control (same-origin black logo on transparency):</p>
<img id=control src="/control.png" width=64 height=64>
<script>
const ids = ['subject', 'control'];
const t0 = performance.now();
const state = () => Object.fromEntries(ids.map((id) => {
    const el = document.getElementById(id);
    return [id, {verdict: el.getAttribute('data-myeyes-image'), filter: getComputedStyle(el).filter,
                 complete: el.complete, natural: [el.naturalWidth, el.naturalHeight]}];
}));
let seen = 0;
const timer = setInterval(() => {
    const s = state();
    if (s.control.verdict && !seen) { seen = performance.now(); }
    if ((seen && performance.now() - seen > 6000) || performance.now() - t0 > %(limit)d) {
        clearInterval(timer);
        fetch('/report', {method: 'POST', body: JSON.stringify({
            images: s,
            theme: {mode: document.documentElement.getAttribute('data-darkreader-mode'),
                    scheme: document.documentElement.getAttribute('data-darkreader-scheme'),
                    triageSheet: !!document.querySelector('style.darkreader--myeyes-images'),
                    bodyBg: getComputedStyle(document.body).backgroundColor},
            waitedMs: Math.round(performance.now() - t0)})});
    }
}, 500);
</script>
"""


def control_png() -> bytes:
    """A 64x64 near-black disc on a transparent background, as a PNG (stdlib only)."""
    size, rows = 64, []
    for y in range(size):
        row = b"".join(
            b"\x0a\x0a\x0a\xff" if (x - 31.5) ** 2 + (y - 31.5) ** 2 <= 24**2 else b"\x00\x00\x00\x00"
            for x in range(size)
        )
        rows.append(b"\x00" + row)

    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")


def serve(page: str, report: dict, got: threading.Event) -> ThreadingHTTPServer:
    control = control_png()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):  # silence the per-request log
            pass

        def _send(self, body: bytes, ctype: str):
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/control.png":
                self._send(control, "image/png")
            else:
                self._send(page.encode(), "text/html; charset=utf-8")

        def do_POST(self):
            report.update(json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0)))))
            self._send(b"ok", "text/plain")
            got.set()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--image", default=GMAIL_LOGO, help="URL of the image under test (default: Gmail's header logo)")
    ap.add_argument("--size", default="109x40", help="rendered size WxH in CSS px (default: 109x40, as Gmail renders it)")
    ap.add_argument("--expect", choices=["invert", "dim", "glare", "none"], help="exit 1 unless the image gets this treatment")
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None, help="Firefox binary (default: web-ext's own lookup)")
    ap.add_argument("--timeout", type=int, default=120, help="seconds to wait for the report")
    args = ap.parse_args()

    width, height = (int(n) for n in args.size.lower().split("x"))
    web_ext = REPO / "node_modules/.bin/web-ext"
    if not (args.build_dir / "manifest.json").exists() or not web_ext.exists():
        print(f"need a debug build in {args.build_dir} and web-ext ({web_ext}): npm install && npm run debug -- --firefox", file=sys.stderr)
        return 2

    page = PAGE % {"image": args.image, "width": width, "height": height, "limit": (args.timeout - 20) * 1000}
    report: dict = {}
    got = threading.Event()
    server = serve(page, report, got)
    url = f"http://127.0.0.1:{server.server_address[1]}/"

    cmd = [str(web_ext), "run", "--source-dir", str(args.build_dir), "--start-url", url,
           "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery"]
    if args.firefox:
        cmd += ["--firefox", args.firefox]
    log_path = Path(tempfile.mkdtemp(prefix="triage-live-check-")) / "web-ext.log"
    with open(log_path, "w") as log:
        # its own process group, so one signal takes down web-ext and the Firefox it started
        proc = subprocess.Popen(cmd, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            ok = got.wait(args.timeout)
        finally:
            os.killpg(proc.pid, signal.SIGTERM)
            time.sleep(1)
            server.shutdown()

    if not ok:
        print(f"no report within {args.timeout} s: see {log_path}", file=sys.stderr)
        return 1
    print(json.dumps(report, indent=1))
    if not report["theme"]["triageSheet"] or report["images"]["control"]["verdict"] != "invert":
        print("harness problem: the theme or triage did not run (the control should be inverted)", file=sys.stderr)
        return 1
    if args.expect:
        got_treatment = report["images"]["subject"]["verdict"] or "none"
        if got_treatment != args.expect:
            print(f"expected {args.expect}, got {got_treatment}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
