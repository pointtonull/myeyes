#!/usr/bin/env -S uv run --script --quiet
# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""The base sanity check: is MyEyes! dark on the real sites of daily use?

    tools/sites_live_check.py                     # every site
    tools/sites_live_check.py --site arxiv        # one (repeatable)

Sites (adr/0014): Amazon, eBay, Google Docs, Google Sheets, Hacker News, BBC News, Goodreads, arXiv.

One throwaway headless Firefox (web-ext's temp profile, never your own) with a copy of the debug build,
dark colour scheme and reduced motion as on Carlos's Mac. A probe added to the copy's background page
opens each site in turn, hides its cookie banner, and at the top and one screen further down shoots the
viewport and asks the extension for its report's style list (adr/0013). Verdict per site, on the brighter
of the two shots:

    ok          at most BRIGHT_LIMIT of the screen is bright
    FAIL        more than that, themed or not
    NOT JUDGED  the site did not show its content (bot wall, consent page, changed markup, no network)

The style list (still light, hard to read) is printed under each site for a human to read; it does not
decide the verdict. Screenshots go to --out (default build/sanity). A FAIL's screenshot is bright.

Exit 0 all ok, 1 a FAIL, 2 nothing failed but a site was not judged, 3 the harness itself failed.
Needs the debug build (`npm run debug -- --firefox`), web-ext (`npm install`), Firefox, the network and
Pillow. Sites change and some refuse automated browsers: read NOT JUDGED as "look by hand".
"""
import argparse
import base64
import io
import json
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from live_check_teardown import teardown  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
FIREFOX_MAC = "/Applications/Firefox.app/Contents/MacOS/firefox"
# where a policy install downloads the released MyEyes! from (adr/0004): the check is of the build only
MYEYES_HOSTS = "www.pointtonull.dev,addons.mozilla.org"

# name: (address, a selector only the real content has)
SITES = {
    "amazon": ("https://www.amazon.co.uk/s?k=kettle", '[data-component-type="s-search-result"]'),
    "ebay": ("https://www.ebay.co.uk/sch/i.html?_nkw=kettle", ".srp-results li"),
    # Google's own public API sample documents
    "google-docs": ("https://docs.google.com/document/d/195j9eDD3ccgjQRttHhJPymLJUCOUjs-jmwTrekvdjFE/edit",
                    ".kix-appview-editor"),
    "google-sheets": ("https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit",
                      "#waffle-grid-container, .grid-container"),
    "hacker-news": ("https://news.ycombinator.com/", ".athing"),
    "bbc-news": ("https://www.bbc.co.uk/news", "main h2"),
    "goodreads": ("https://www.goodreads.com/book/show/2767052-the-hunger-games", '[data-testid="bookTitle"]'),
    "arxiv": ("https://arxiv.org/abs/1706.03762", "#abs"),
}

VIEWPORT = [1366, 683]  # Firefox on his laptop, as in auto_live_check
LOAD_S = 30  # for the page to load, and again for its content to show
SETTLE_S = 6  # after that, and after scrolling: late content, the theme's passes over it, the image triage
# sRGB grey at relative luminance 0.4, above which utils/style-list calls a surface still light
BRIGHT_GREY = 170
# more of the screen than this above BRIGHT_GREY is a page that hurts to look at
BRIGHT_LIMIT = 0.10

PROBE = """
(async () => {
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
    const post = (body) => fetch(REPORT, {method: 'POST', body: JSON.stringify(body)});
    const run = async (tabId, code) => (await browser.tabs.executeScript(tabId, {code}))[0];
    const has = (selector) => `Boolean(document.querySelector(${JSON.stringify(selector)}))`;

    function loaded(tabId) {
        return new Promise((done) => {
            const listener = (id, change, tab) => {
                if (id === tabId && change.status === 'complete' && tab.url !== 'about:blank') {
                    browser.tabs.onUpdated.removeListener(listener);
                    done();
                }
            };
            browser.tabs.onUpdated.addListener(listener);
        });
    }
    // a consent banner would hide a third of the page: anything pinned, banner-sized and about cookies
    const HIDE_BANNERS = `for (const el of document.querySelectorAll('body *')) {
        const {position} = getComputedStyle(el);
        if ((position === 'fixed' || position === 'sticky') && el.offsetHeight > 100
            && el.offsetHeight < innerHeight * 0.75 && /cookie/i.test(el.textContent)) {
            el.style.setProperty('display', 'none', 'important');
        }
    }`;
    // MyEyes! opens a help tab on a first run, and a hidden tab never runs the theme
    async function alone(tabId) {
        await browser.tabs.update(tabId, {active: true});
        const others = (await browser.tabs.query({})).filter((tab) => tab.id !== tabId);
        await browser.tabs.remove(others.map((tab) => tab.id));
    }

    await sleep(4000);
    const addons = (await browser.management.getAll())
        .filter((addon) => addon.type === 'extension' && addon.enabled)
        .map((addon) => `${addon.name} ${addon.version}`);
    await post({addons});
    const tab = await browser.tabs.create({url: START, active: true});
    await sleep(1500);
    // the window is bigger than its viewport by the toolbars
    const [width, height] = await run(tab.id, '[outerWidth - innerWidth, outerHeight - innerHeight]');
    await browser.windows.update(tab.windowId, {width: VIEWPORT[0] + width, height: VIEWPORT[1] + height});

    for (const [name, url, proof] of SITES) {
        try {
            await alone(tab.id);
            const done = loaded(tab.id);
            await browser.tabs.update(tab.id, {url});
            await Promise.race([done, sleep(LOAD_MS)]);
            const deadline = Date.now() + LOAD_MS;
            while (Date.now() < deadline && !await run(tab.id, has(proof)).catch(() => false)) {
                await sleep(500);
            }
            await sleep(SETTLE_MS);
            await alone(tab.id);
            const seen = await run(tab.id, `({
                title: document.title,
                loaded: ${has(proof)},
                themed: ${has('style.darkreader')},
                viewport: [innerWidth, innerHeight],
            })`);
            const shots = [];
            for (const view of ['top', 'below']) {
                if (view === 'below') {
                    await run(tab.id, `scrollBy({top: innerHeight, behavior: 'instant'})`);
                    await sleep(SETTLE_MS);
                }
                await run(tab.id, HIDE_BANNERS);
                await sleep(500);
                const styles = await browser.tabs.sendMessage(tab.id, {type: 'ui-cs-style-list'}, {frameId: 0})
                    .catch(() => null);
                shots.push({view, styles, png: await browser.tabs.captureTab(tab.id, {format: 'png'})});
            }
            await post({name, seen, shots});
        } catch (error) {
            await post({name, error: String(error)});
        }
    }
})();
"""


def bright_share(png: bytes) -> float:
    """The share of the picture's pixels that are still light."""
    with Image.open(io.BytesIO(png)) as picture:
        histogram = picture.convert("L").histogram()
    return sum(histogram[BRIGHT_GREY + 1:]) / sum(histogram)


def judge(seen: dict, bright: float) -> tuple[str, str]:
    """The verdict on one site and why."""
    if not seen["loaded"]:
        return "NOT JUDGED", f"no content to judge, the page's title is {seen['title']!r}"
    if bright > BRIGHT_LIMIT:
        return "FAIL", "still bright" if seen["themed"] else "still bright, never themed"
    return "ok", "themed" if seen["themed"] else "left alone, it is dark by itself"


def exit_code(verdicts: list[str]) -> int:
    if "FAIL" in verdicts:
        return 1
    return 2 if "NOT JUDGED" in verdicts else 0


def probed_copy(build_dir: Path, directory: Path, report: str, start: str, names: list[str]) -> Path:
    """A copy of the build whose background page also runs the probe."""
    shutil.copytree(build_dir, directory)
    manifest_path = directory / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["permissions"].append("management")
    manifest_path.write_text(json.dumps(manifest))
    constants = {"REPORT": report, "START": start, "VIEWPORT": VIEWPORT, "LOAD_MS": LOAD_S * 1000,
                 "SETTLE_MS": SETTLE_S * 1000, "SITES": [[name, *SITES[name]] for name in names]}
    header = "".join(f"const {name} = {json.dumps(value)};\n" for name, value in constants.items())
    (directory / "background" / "probe.js").write_text(header + PROBE)
    page = directory / "background" / "index.html"
    html = page.read_text()
    if "</head>" not in html:
        sys.exit(f"{page}: no </head> to add the probe before")
    page.write_text(html.replace("</head>", '<script src="probe.js" defer></script></head>', 1))
    return directory


def serve(reports: queue.Queue) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *arguments):
            del format, arguments

        def do_GET(self):
            body = b"<!doctype html><title>sanity check</title><body style='background:#111'>"
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            reports.put(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def report_site(report: dict, out: Path) -> str:
    """Print one site's verdict, keep its screenshot; returns the verdict."""
    name = report["name"]
    if "error" in report:
        print(f"{'NOT JUDGED':11} {name:14} {report['error']}", flush=True)
        return "NOT JUDGED"
    shares = {}
    for shot in report["shots"]:
        png = base64.b64decode(shot["png"].split(",", 1)[1])
        (out / f"{name}-{shot['view']}.png").write_bytes(png)
        shares[shot["view"]] = bright_share(png)
    verdict, why = judge(report["seen"], max(shares.values()))
    if report["seen"]["viewport"] != VIEWPORT:
        why += f", viewport {report['seen']['viewport']} not {VIEWPORT}"
    bright = " ".join(f"{view} {share:3.0%}" for view, share in shares.items())
    print(f"{verdict:11} {name:14} bright: {bright}  {why}", flush=True)
    for shot in report["shots"]:
        if shot["styles"] and verdict != "NOT JUDGED":
            print(f"{'':14}{shot['view']}:")
            print("\n".join(f"{'':16}{line}" for line in shot["styles"].splitlines()), flush=True)
    return verdict


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--site", action="append", choices=list(SITES), help="default: every site")
    parser.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    parser.add_argument("--out", type=Path, default=REPO / "build/sanity")
    parser.add_argument("--web-ext", type=Path, default=REPO / "node_modules/.bin/web-ext")
    parser.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else "firefox")
    args = parser.parse_args()
    if not (args.build_dir / "manifest.json").exists() or not args.web_ext.exists():
        print("need a debug build and web-ext: npm install && npm run debug -- --firefox", file=sys.stderr)
        sys.exit(3)
    names = args.site or list(SITES)
    args.out.mkdir(parents=True, exist_ok=True)
    for name in names:  # an earlier run's picture must not pass for this one's
        for view in ("top", "below"):
            (args.out / f"{name}-{view}.png").unlink(missing_ok=True)
    built = json.loads((args.build_dir / "manifest.json").read_text())
    expected = f"{built['name']} {built['version']}"

    reports: queue.Queue = queue.Queue()
    server = serve(reports)
    port = server.server_address[1]
    start = f"http://127.0.0.1:{port}/"
    work = Path(tempfile.mkdtemp(prefix="sites-live-check-"))
    add_on = probed_copy(args.build_dir, work / "addon", f"{start}report", start, names)
    cmd = [str(args.web_ext.absolute()), "run", "--source-dir", str(add_on), "--start-url", start,
           "--firefox", args.firefox, "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery",
           "--pref=layout.css.prefers-color-scheme.content-override=0", "--pref=ui.prefersReducedMotion=1",
           f"--pref=network.dns.localDomains={MYEYES_HOSTS}"]
    env = {**os.environ, "PATH": "/opt/homebrew/bin:" + os.environ.get("PATH", ""),
           "MOZ_HEADLESS_WIDTH": str(VIEWPORT[0] + 100), "MOZ_HEADLESS_HEIGHT": str(VIEWPORT[1] + 200)}
    log_path = work / "web-ext.log"
    verdicts: list[str] = []
    failure = ""
    with open(log_path, "w") as log:
        # its own process group, so one signal takes down web-ext and the Firefox it started
        proc = subprocess.Popen(cmd, cwd=work, stdout=log, stderr=subprocess.STDOUT, start_new_session=True, env=env)
        try:
            addons = reports.get(timeout=90)["addons"]
            if [a for a in addons if a.startswith("MyEyes!")] != [expected]:
                failure = f"the browser runs {addons}, not only the build under test ({expected})"
            else:
                for _ in names:
                    verdicts.append(report_site(reports.get(timeout=2 * LOAD_S + 2 * SETTLE_S + 30), args.out))
        except queue.Empty:
            failure = "the probe stopped reporting"
        finally:
            teardown(proc, port)
            server.shutdown()
    if failure:
        print(f"{failure}; see {log_path}", file=sys.stderr)
        sys.exit(3)
    shutil.rmtree(work)
    print(f"{verdicts.count('ok')}/{len(verdicts)} ok, screenshots in {args.out}")
    sys.exit(exit_code(verdicts))


if __name__ == "__main__":
    main()
