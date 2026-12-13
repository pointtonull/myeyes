"""Measure the corpus in a THROWAWAY headless Firefox (fresh profile, never your own) and save the result.

    node tools/triage_corpus/build_measure.cjs . tools/triage_corpus   # bundle src/utils/image-triage.ts + measure.js
    python3 tools/triage_corpus/run_measure.py <corpus data dir> <result.json> [--timeout 300]

Serves this folder at /, the corpus at /data/, and saves what the page POSTs to /result. The result holds the
raw pixels of every sample (tens of MB of other people's images): it must be written OUTSIDE the repo.
"""
import argparse
import http.server
import os
import pathlib
import shutil
import subprocess
import tempfile
import threading
import time

FIREFOX = os.environ.get("FIREFOX", "/Applications/Firefox.app/Contents/MacOS/firefox")
TOOL = pathlib.Path(__file__).resolve().parent
REPO = TOOL.parent.parent

parser = argparse.ArgumentParser()
parser.add_argument("data", type=pathlib.Path)
parser.add_argument("result", type=pathlib.Path)
parser.add_argument("--timeout", type=int, default=300)
args = parser.parse_args()
if args.result.resolve().is_relative_to(REPO):
    parser.error(f"write the result outside {REPO}: it holds the pixels of the corpus images, which are never committed")
args.result.unlink(missing_ok=True)


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = path.split("?")[0]
        if path.startswith("/data/"):
            return str(args.data.resolve() / path[len("/data/"):])
        return str(TOOL / path.lstrip("/"))

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        args.result.write_bytes(body)
        self.send_response(204)
        self.end_headers()

    def log_message(self, format, *args):  # noqa: A002 - the base class's signature; silence the access log
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
profile = tempfile.mkdtemp(prefix="triage-measure-")
# microsecond timers (the default clamps performance.now() to 1 ms); only in this throwaway profile
pathlib.Path(profile, "user.js").write_text('user_pref("privacy.reduceTimerPrecision", false);\nuser_pref("privacy.resistFingerprinting", false);\n')
proc = subprocess.Popen(
    [FIREFOX, "--headless", "--no-remote", "--profile", profile, f"http://127.0.0.1:{server.server_port}/measure.html"],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)
try:
    deadline = time.time() + args.timeout
    while time.time() < deadline and not args.result.exists():
        time.sleep(1)
finally:
    proc.terminate()
    try:
        proc.wait(10)
    except subprocess.TimeoutExpired:
        proc.kill()
    server.shutdown()
    shutil.rmtree(profile, ignore_errors=True)
print("saved" if args.result.exists() else "TIMED OUT", args.result)
