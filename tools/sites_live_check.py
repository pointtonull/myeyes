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
    FAIL        more than that, themed or not; or a named element (ELEMENTS) with more than
                ELEMENT_BRIGHT_LIMIT of its own pixels light, which a small box can have under a dark screen
    NOT JUDGED  the site did not show its content (bot wall, consent page, changed markup, no network),
                or a named element was not on the screen at the top or below

The screen's share leaves out the photographs the image triage left alone (adr/0014): an <img> of MIN_PHOTO_SIDE
or more with no data-myeyes-image is drawn as the site sent it, and a news front page is mostly such photos
(BBC News read 14% bright on its own pictures). Their share is printed apart, "photos left alone". One that is
mostly white (more than MOSTLY_WHITE of it near white) still counts: the triage dims those, so one it left
white is a defect.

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

from PIL import Image, ImageChops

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
    # a SvelteKit page: the HTML is an empty shell and the content comes in with the script
    "ankiweb": ("https://ankiweb.net/shared/decks", "a"),
}

# site: {what a person calls it: a selector for it}. A named element is judged by its own pixels as well as by
# the screen's, because a small box can stay light under a page that is 2% bright (adr/0014, revisit 2026-12-22).
ELEMENTS = {
    "ebay": {"All Categories box": "#gh-cat"},
}

VIEWPORT = [1366, 683]  # Firefox on his laptop, as in auto_live_check
LOAD_S = 30  # for the page to load, and again for its content to show
SETTLE_S = 6  # after that, and after scrolling: late content, the theme's passes over it, the image triage
# sRGB grey at relative luminance 0.4, above which utils/style-list calls a surface still light
BRIGHT_GREY = 170
# more of the screen than this above BRIGHT_GREY is a page that hurts to look at
BRIGHT_LIMIT = 0.10
# more of a named element's own pixels than this above BRIGHT_GREY is a box left light. eBay's All Categories box
# read 97% light and 0% once darkened (adr/0014); a dark box has only its text that bright, a quarter at most
ELEMENT_BRIGHT_LIMIT = 0.5
# an <img> this wide and tall is a photograph to the triage (minSide in src/utils/image-triage.ts); smaller is an icon
MIN_PHOTO_SIDE = 48
# sRGB grey at relative luminance 0.8, the triage's "near white"; more than MOSTLY_WHITE of an image above it is
# "mostly white", which the triage always dims
NEAR_WHITE_GREY = 231
MOSTLY_WHITE = 0.3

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
    // where each named element is on the screen now, in CSS pixels; null when none of its matches is in view
    const boxes = (tabId, named) => run(tabId, `(() => {
        const found = {};
        for (const [label, selector] of Object.entries(${JSON.stringify(named)})) {
            const rect = [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect())
                .find((r) => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0
                    && r.left < innerWidth && r.top < innerHeight);
            found[label] = rect ? {x: rect.x, y: rect.y, width: rect.width, height: rect.height} : null;
        }
        return found;
    })()`);
    // the photographs on the screen the triage left alone: no verdict on the image (it removes the attribute for "none"
    // and writes the others), as big as the triage's smallest. Boxes in CSS pixels
    const photos = (tabId) => run(tabId, `[...document.querySelectorAll('img:not([data-myeyes-image])')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width >= ${MIN_PHOTO_SIDE} && r.height >= ${MIN_PHOTO_SIDE} && r.right > 0 && r.bottom > 0
            && r.left < innerWidth && r.top < innerHeight)
        .map((r) => ({x: r.x, y: r.y, width: r.width, height: r.height}))`);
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
                const found = await boxes(tab.id, ELEMENTS[name] || {});
                const left = await photos(tab.id);
                shots.push({view, styles, boxes: found, photos: left,
                    png: await browser.tabs.captureTab(tab.id, {format: 'png'})});
            }
            await post({name, seen, shots});
        } catch (error) {
            await post({name, error: String(error)});
        }
    }
})();
"""


def light_share(picture: Image.Image) -> float:
    """The share of the picture's pixels that are still light."""
    histogram = picture.convert("L").histogram()
    return sum(histogram[BRIGHT_GREY + 1:]) / sum(histogram)


def bright_shares(png: bytes, photos: list[dict] | None = None, viewport: list[int] | None = None) -> tuple[float, float]:
    """The share of the whole screenshot that is still light, and the share of it that is photographs left alone.

    `photos` are the boxes (CSS pixels, as the probe measured them) of the images the triage gave no verdict, in a
    page `viewport` CSS pixels wide and tall. A light pixel inside one does not count towards the first share, and
    is the second, unless most of its box is near white: the triage dims those, so one left white is a defect.
    """
    with Image.open(io.BytesIO(png)) as picture:
        grey = picture.convert("L")
    left_alone = Image.new("L", grey.size, 0)
    scale = grey.width / (viewport or VIEWPORT)[0]
    for box in photos or []:
        edges = (max(box["x"], 0), max(box["y"], 0),
                 min(box["x"] + box["width"], (viewport or VIEWPORT)[0]),
                 min(box["y"] + box["height"], (viewport or VIEWPORT)[1]))
        x0, y0, x1, y1 = (round(edge * scale) for edge in edges)
        if x1 <= x0 or y1 <= y0:
            continue
        near_white = sum(grey.crop((x0, y0, x1, y1)).histogram()[NEAR_WHITE_GREY + 1:]) / ((x1 - x0) * (y1 - y0))
        if near_white <= MOSTLY_WHITE:
            left_alone.paste(255, (x0, y0, x1, y1))
    light = grey.point([0] * (BRIGHT_GREY + 1) + [255] * (255 - BRIGHT_GREY))
    total = grey.width * grey.height
    in_photos = ImageChops.darker(light, left_alone).histogram()[255]
    return (light.histogram()[255] - in_photos) / total, in_photos / total


def element_share(png: bytes, box: dict, viewport: list[int]) -> float | None:
    """The share of one named element's own pixels that are still light; None when none of it is on the screen.

    `box` is the element's rectangle in CSS pixels as the probe measured it, `viewport` the page's size in them,
    so the picture may be bigger than the viewport (a high-density screen) and the crop still lands on the element.
    """
    left, top = max(box["x"], 0), max(box["y"], 0)
    right, bottom = min(box["x"] + box["width"], viewport[0]), min(box["y"] + box["height"], viewport[1])
    with Image.open(io.BytesIO(png)) as picture:
        scale = picture.width / viewport[0]
        x0, y0, x1, y1 = (round(edge * scale) for edge in (left, top, right, bottom))
        if x1 <= x0 or y1 <= y0:
            return None
        return light_share(picture.crop((x0, y0, x1, y1)))


def judge(seen: dict, bright: float, elements: dict[str, float | None] | None = None) -> tuple[str, str]:
    """The verdict on one site and why. `elements` is each named element's light share, None if never on screen."""
    elements = elements or {}
    if not seen["loaded"]:
        return "NOT JUDGED", f"no content to judge, the page's title is {seen['title']!r}"
    reasons = []
    if bright > BRIGHT_LIMIT:
        reasons.append("still bright" if seen["themed"] else "still bright, never themed")
    reasons += [f"{label} still light, {share:.0%} of its pixels" for label, share in elements.items()
                if share is not None and share > ELEMENT_BRIGHT_LIMIT]
    if reasons:
        return "FAIL", "; ".join(reasons)
    unseen = [label for label, share in elements.items() if share is None]
    if unseen:  # changed markup, as adr/0014 reads a missing proof
        return "NOT JUDGED", f"{', '.join(unseen)} not on the screen at the top or below, changed markup?"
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
                 "SETTLE_MS": SETTLE_S * 1000, "MIN_PHOTO_SIDE": MIN_PHOTO_SIDE,
                 "SITES": [[name, *SITES[name]] for name in names],
                 "ELEMENTS": {name: ELEMENTS[name] for name in names if name in ELEMENTS}}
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
    shares, photo_shares = {}, {}
    elements: dict[str, float | None] = {}  # each named element's light share, on the shot where it is lightest
    for shot in report["shots"]:
        png = base64.b64decode(shot["png"].split(",", 1)[1])
        (out / f"{name}-{shot['view']}.png").write_bytes(png)
        shares[shot["view"]], photo_shares[shot["view"]] = bright_shares(png, shot.get("photos"),
                                                                         report["seen"]["viewport"])
        for label, box in (shot.get("boxes") or {}).items():
            share = element_share(png, box, report["seen"]["viewport"]) if box else None
            seen_before = elements.get(label)
            elements[label] = share if seen_before is None else max(seen_before, share or 0.0)
    verdict, why = judge(report["seen"], max(shares.values()), elements)
    if report["seen"]["viewport"] != VIEWPORT:
        why += f", viewport {report['seen']['viewport']} not {VIEWPORT}"
    bright = " ".join(f"{view} {share:3.0%}" for view, share in shares.items())
    if any(photo_shares.values()):
        bright += ", photos left alone " + " ".join(f"{view} {share:.0%}" for view, share in photo_shares.items())
    bright += "".join(f", {label} {'not seen' if share is None else format(share, '.0%')}"
                      for label, share in elements.items())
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
    parser.add_argument("--scheme", choices=["dark", "light"], default="dark",
                        help="the browser's colour scheme (prefers-color-scheme); default dark, as on Carlos's Mac")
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
           f"--pref=layout.css.prefers-color-scheme.content-override={0 if args.scheme == 'dark' else 1}",
           "--pref=ui.prefersReducedMotion=1",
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
