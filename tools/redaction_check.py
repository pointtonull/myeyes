#!/usr/bin/env python3
"""Does the report screenshot leak text? (adr/0012)

A throwaway headless Firefox runs the real page mapping and painting modules on
test pages, twice with different secrets of the same shape (monospace). With
nothing leaking the two redacted shots are the same picture, while the untouched
shots differ. Also run with overlay scrollbars, the scrollbar on the left, at
150 % scale, and unthemed.

A MyEyes! that a policy installs on this Mac darkens the throwaway profile too;
"unthemed" takes its add-on id to switch it off.

    python3 tools/redaction_check.py [--out DIR]

The PNGs of the last variant of each page stay in DIR, to look at.
"""
import argparse
import base64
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
HERE = Path(__file__).resolve().parent / "redaction_check"
BIN = REPO / "node_modules/.bin"
VARIANTS = {
    "default": [],
    "overlay": ["--pref=ui.useOverlayScrollbars=1"],
    "leftbar": ["--pref=ui.useOverlayScrollbars=0", "--pref=layout.scrollbar.side=3"],
    "scale150": ["--pref=layout.css.devPixelsPerPx=1.5"],
    "unthemed": [],
}
# a temporary add-on stands in for an installed one of the same id
IDS = {"unthemed": "myeyes@pointtonull.github.io"}
PAGES = ["basic", "rtl", "big"]
# a pixel counts as different above this, in any channel: a readable glyph is
# far above it, the ink colour read from two sets of glyphs is below it
TOLERANCE = 40
MANIFEST = {
    "manifest_version": 2,
    "name": "redaction check",
    "version": "1",
    "permissions": ["<all_urls>", "tabs"],
    "background": {"scripts": ["background.js"]},
    "content_scripts": [{"matches": ["<all_urls>"], "js": ["content.js"]}],
}


def build(tmp: Path) -> Path:
    js, ext = tmp / "js", tmp / "ext"
    ext.mkdir()
    subprocess.run([BIN / "tsc", "--outDir", js, "--rootDir", REPO / "src", "--module", "es2022", "--moduleResolution", "bundler",
                    "--target", "es2022", "--lib", "dom,es2022", "--types", "chrome", "--strict", "--skipLibCheck",
                    REPO / "src/inject/redaction-map.ts", REPO / "src/ui/popup/body/report-shot.ts"], cwd=REPO, check=True)
    for name in ("background", "content"):
        entry = js / f"check-{name}.js"
        entry.write_text((HERE / f"{name}.js").read_text())
        subprocess.run([BIN / "rollup", entry, "--format", "iife", "--file", ext / f"{name}.js", "--silent"], cwd=REPO, check=True)
    return ext


def serve(out: Path):
    results, done = [], threading.Event()
    queue: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            if os.environ.get("REDACTION_CHECK_DEBUG"):
                print(format % args, file=sys.stderr, flush=True)

        def reply(self, body: bytes, kind: str):
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            self.reply((HERE / "page.html").read_bytes(), "text/html; charset=utf-8")

        def do_POST(self):
            report = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            for kind in ("raw", "redacted"):
                data = report.pop(kind, None)
                if data:
                    (out / f"{report['page']}-{report['v']}-{kind}.png").write_bytes(base64.b64decode(data.split(",", 1)[1]))
            results.append(report)
            following = queue.pop(0) if queue else None
            self.reply(json.dumps({"next": following}).encode(), "application/json")
            if not following:
                done.set()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, queue, results, done


def run_variant(name: str, ext: Path, out: Path, timeout: int) -> list[dict]:
    out.mkdir(parents=True, exist_ok=True)
    gecko = {"id": IDS.get(name, "redaction-check@myeyes.invalid")}
    (ext / "manifest.json").write_text(json.dumps({**MANIFEST, "browser_specific_settings": {"gecko": gecko}}))
    server, queue, results, done = serve(out)
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    urls = [f"{base}?page={page}&v={v}&tolerance={TOLERANCE}" for page in PAGES for v in "ab"]
    queue.extend(urls[1:])
    log = out / "web-ext.log"
    with open(log, "w") as sink:
        # its own process group, so one signal takes down web-ext and the Firefox it started
        proc = subprocess.Popen([BIN / "web-ext", "run", "--source-dir", ext, "--start-url", urls[0], "--arg=--headless",
                                 "--no-reload", "--no-input", "--no-config-discovery",
                                 # errors of the page and the add-on end up in the log
                                 "--pref=devtools.console.stdout.content=true", "--pref=devtools.console.stdout.chrome=true",
                                 *VARIANTS[name]],
                                stdout=sink, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            if not done.wait(timeout):
                print(f"{name}: stopped after {len(results)} of {len(urls)} shots, see {log}", file=sys.stderr)
        finally:
            os.killpg(proc.pid, signal.SIGTERM)
            proc.wait(20)
            server.shutdown()
    time.sleep(1)
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, help="where the PNGs stay (default: a temporary directory)")
    parser.add_argument("--variant", choices=VARIANTS, action="append", help="only this one (repeatable)")
    parser.add_argument("--timeout", type=int, default=90, help="seconds per browser run")
    args = parser.parse_args()
    out = args.out or Path(tempfile.mkdtemp(prefix="redaction-check-shots-"))
    failures = []
    with tempfile.TemporaryDirectory(prefix="redaction-check-") as tmp:
        ext = build(Path(tmp))
        for name in args.variant or VARIANTS:
            results = run_variant(name, ext, out / name, args.timeout)
            if len(results) < 2 * len(PAGES):
                failures.append(f"{name}: not every shot came back")
            for result in results:
                print(name, json.dumps(result))
                if result.get("error"):
                    failures.append(f"{name} {result['page']}: {result['error']}")
                elif not result["refusedOtherTab"]:
                    failures.append(f"{name} {result['page']}: took a picture with another tab showing")
                elif result["v"] == "b":
                    if result["leaked"]:
                        failures.append(f"{name} {result['page']}: {result['leaked']} pixels follow the secrets")
                    if not result["control"]:
                        failures.append(f"{name} {result['page']}: the untouched shots do not differ, nothing was tested")
    print(f"PNGs: {out}")
    print("\n".join(failures) or "OK: no pixel of any redacted shot follows the secrets")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
