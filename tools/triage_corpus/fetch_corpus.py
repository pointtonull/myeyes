#!/usr/bin/env python3
"""Rebuild the image-triage calibration corpus (adr/0003) in a data directory OUTSIDE the repo.

    python3 tools/triage_corpus/fetch_corpus.py /tmp/triage_corpus_data

The images are other people's files and are never committed: `corpus.json` lists them (class = the
folder an image goes in, name, and where it comes from) and this script fetches them:

  url             downloaded (Wikimedia is paced: low volume, descriptive User-Agent)
  page + window   a screenshot of that page in a throwaway headless Firefox (pages change: the stats drift)
  derived_from    made from another corpus file by derive_lossless.py (needs Pillow + numpy), run for you

Re-running is safe: files already there are kept (delete one to fetch it again). A file whose size differs
from the `bytes` in corpus.json changed upstream since the numbers in adr/0003 were taken: it is reported
(CHANGED for a URL, NEW SCREENSHOT for a page), and the thresholds were not cut on it. `manifest.json` is written last, for every file in the directory
(`measure.js` enumerates only that file). Downloaded files are untrusted data: this script only writes them.
"""
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0"
WM_UA = "triage-corpus/1.0 (image calibration, low volume)"
FIREFOX = os.environ.get("FIREFOX", "/Applications/Firefox.app/Contents/MacOS/firefox")
HERE = pathlib.Path(__file__).resolve().parent


def get(url: str) -> bytes:
    for attempt in range(5):
        try:
            ua = WM_UA if "wikimedia.org" in url else UA
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": ua}), timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            time.sleep(10 * (attempt + 1))
    raise RuntimeError("unreachable")


def screenshot(page: str, window: str, dest: pathlib.Path) -> None:
    """The page in a throwaway headless Firefox profile (never your own), `window` like 1000x1400."""
    profile = tempfile.mkdtemp(prefix="triage-shot-")
    try:
        subprocess.run(
            [FIREFOX, "--headless", "--no-remote", "--profile", profile, "--screenshot", str(dest), f"--window-size={window.replace('x', ',')}", page],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90, check=False,
        )
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    if not (dest.exists() and dest.stat().st_size):
        raise RuntimeError("no screenshot taken")


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    root = pathlib.Path(sys.argv[1])
    rows = json.loads((HERE / "corpus.json").read_text())
    failed = []
    for row in rows:
        path = root / row["class"] / row["name"]
        path.parent.mkdir(parents=True, exist_ok=True)
        if "derived_from" in row or (path.exists() and path.stat().st_size):
            continue
        try:
            if "url" in row:
                path.write_bytes(get(row["url"]))
            else:
                screenshot(row["page"], row["window"], path)
        except Exception as e:  # noqa: BLE001 - report and carry on: one dead link must not stop the rest
            path.unlink(missing_ok=True)
            failed.append(f"{row['class']}/{row['name']}: {e}")
            continue
        if "wikimedia.org" in row.get("url", ""):
            time.sleep(2.5)
    if any("derived_from" in r and not (root / r["class"] / r["name"]).exists() for r in rows):
        # a separate isolated interpreter: Pillow reads untrusted files there, not here
        subprocess.run([sys.executable, "-I", str(HERE / "derive_lossless.py"), str(root)], check=True)
    manifest = {}
    for row in rows:
        key = f"{row['class']}/{row['name']}"
        path = root / key
        if not path.exists():
            continue
        size = path.stat().st_size
        if size != row["bytes"] and "derived_from" not in row:  # a derived file follows its source: that one is reported
            what = "CHANGED" if "url" in row else "NEW SCREENSHOT"  # a page moves on: its stats are new data, not adr/0003's
            print(f"{what} {key}: {size} bytes, was {row['bytes']} when adr/0003 was measured")
        manifest[key] = {"class": row["class"], "bytes": size, "url": row.get("url") or row.get("page", "")}
    for path in sorted(root.glob("*/*")):  # files added by hand belong to their folder's class
        manifest.setdefault(f"{path.parent.name}/{path.name}", {"class": path.parent.name, "bytes": path.stat().st_size, "url": ""})
    (root / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(len(manifest), "files in", root, f"({len(rows)} in corpus.json)")
    for line in failed:
        print("FAILED", line)
    return 1 if failed else 0


sys.exit(main())
