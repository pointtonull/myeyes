#!/usr/bin/env -S uv run --script --quiet
# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Shoot a public page as it is and with MyEyes!, for the before/after pictures.

    tools/before_after.py https://www.nicklevesque.com/ --out brand/screenshots --name example

Two throwaway headless Firefoxes (web-ext's temp profile, never your own), so no bright page is ever
on screen: the first has only a tiny "shooter" add-on, the second also the released MyEyes! from AMO
(what people get). The shooter scrolls the page once to wake lazy content, goes back, stops every
video on the same frame, hides the scrollbars and shoots the viewport.

Writes NAME-before.png, NAME-after.png and NAME-before-after.png (left half before, right half after,
with the site's name on it) into --out. --full shoots the whole page instead, to choose a --scroll.
The examples in brand/screenshots/ (without their -before pictures) were made with:

    tools/before_after.py https://www.nicklevesque.com/ --out brand/screenshots --name nicklevesque
    tools/before_after.py https://brookeshaden.com/ --out brand/screenshots --name brookeshaden --jpeg \\
        --scroll 1118 --hide .sqs-popup-overlay --hide .sqs-slide --hide .grecaptcha-badge

The everyday sites, each as `tools/before_after.py URL --out brand/screenshots --name NAME --jpeg`
plus these --hide, which leave out pop-ups, cookie banners, strangers' faces and the location the
site guessed for you (look at every new picture for those before publishing it):

    hacker-news    'https://news.ycombinator.com/front?day=2015-07-14'
    arxiv          https://arxiv.org/abs/1706.03762
    bbc-news       https://www.bbc.co.uk/news/science-environment-33524589
                   '[class*=ConsentBanner]'
    goodreads      https://www.goodreads.com/book/show/1885.Pride_and_Prejudice
                   .SocialSignalsSection .Overlay
    amazon         'https://www.amazon.com/s?k=reading+glasses'
                   .glow-toaster '#nav-global-location-slot'
    ebay           'https://www.ebay.com/sch/i.html?_nkw=desk+lamp'
                   .gdpr-banner--slideup .srp-mask .s-feedback 'li:has(> button.shipping-entry)'
    google-docs    https://docs.google.com/document/d/195j9eDD3ccgjQRttHhJPymLJUCOUjs-jmwTrekvdjFE/edit
                   '#docs-banners'
    google-sheets  https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit
                   '#docs-banners'

Needs the devDependency web-ext (`npm install`, or --web-ext PATH), Firefox and the network.
"""
import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare_shots import ACCENT, BG, INK  # noqa: E402
from live_check_teardown import teardown  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
FONT = REPO / "src/ui/assets/fonts/OpenSans-SemiBold.ttf"
FIREFOX_MAC = "/Applications/Firefox.app/Contents/MacOS/firefox"
AMO_ADDON = "https://addons.mozilla.org/api/v5/addons/addon/myeyes-dark-mode/"
GUID = "myeyes@pointtonull.github.io"
MYEYES_HOSTS = "www.pointtonull.dev,addons.mozilla.org"  # where a policy install downloads it from

MANIFEST = {
    "manifest_version": 2,
    "name": "before-after shooter",
    "version": "1",
    "permissions": ["<all_urls>", "tabs", "management"],
    "background": {"scripts": ["background.js"]},
    "content_scripts": [{"matches": ["<all_urls>"], "js": ["content.js"], "run_at": "document_idle"}],
}

BACKGROUND = """
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// MyEyes! opens its help tab on a first run; a background tab would freeze the page's animations
async function alone(tabId) {
    await browser.tabs.update(tabId, {active: true});
    const others = (await browser.tabs.query({})).filter((tab) => tab.id !== tabId);
    await browser.tabs.remove(others.map((tab) => tab.id));
}
browser.runtime.onMessage.addListener(async (message, sender) => {
    await alone(sender.tab.id);
    if (message.frame) {
        // the window is bigger than its viewport by the toolbars
        const [width, height] = [VIEWPORT[0] + message.frame[0], VIEWPORT[1] + message.frame[1]];
        await browser.windows.update(sender.tab.windowId, {width, height});
    }
    if (message.info) {
        await sleep(1000);
        const options = {format: 'png'};
        if (message.full) {
            options.rect = {x: 0, y: 0, width: VIEWPORT[0], height: message.info.height};
            options.scale = 0.25;
        }
        const png = await browser.tabs.captureTab(sender.tab.id, options);
        const addons = (await browser.management.getAll())
            .filter((addon) => addon.type === 'extension' && addon.enabled)
            .map((addon) => `${addon.name} ${addon.version}`);
        await fetch(REPORT, {method: 'POST', body: JSON.stringify({png, info: {...message.info, addons}})});
    }
});
"""

CONTENT = """
(async () => {
    if (window !== top || location.hostname.replace(/^www[.]/, '') !== HOST) {
        return;
    }
    if (HIDE.length) {
        const style = document.head.appendChild(document.createElement('style'));
        style.textContent = `${HIDE.join(', ')} { display: none !important; }`;
    }
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
    const go = (y) => scrollTo({top: y, behavior: 'instant'});
    document.documentElement.style.scrollbarWidth = 'none';
    await browser.runtime.sendMessage({frame: [outerWidth - innerWidth, outerHeight - innerHeight]});
    await sleep(2000);
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
        go(y);
        await sleep(200);
    }
    go(SCROLL);
    await sleep(SETTLE_MS);
    const videos = [...document.querySelectorAll('video')];
    await Promise.all(videos.map(async (video) => {
        video.pause();
        if (video.readyState < 1) {
            return;
        }
        const seeked = new Promise((done) => video.addEventListener('seeked', done, {once: true}));
        video.currentTime = Math.min(VIDEO_AT, video.duration || VIDEO_AT);
        await Promise.race([seeked, sleep(5000)]);
    }));
    await sleep(2000);
    browser.runtime.sendMessage({full: FULL, info: {
        themed: Boolean(document.querySelector('style.darkreader')),
        viewport: [innerWidth, innerHeight],
        height: document.documentElement.scrollHeight,
        videos: videos.map((video) => video.readyState),
        brokenImages: [...document.images].filter((image) => !image.complete || !image.naturalWidth).length,
        images: document.images.length,
        // pop-ups and banners to pass to --hide
        fixed: [...document.querySelectorAll('body *')]
            .filter((el) => getComputedStyle(el).position === 'fixed' && el.offsetWidth > 50 && el.offsetHeight > 30)
            .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`),
    }});
})();
"""


def released_xpi(directory: Path) -> Path:
    """Download the current AMO release into `directory`."""
    with urllib.request.urlopen(AMO_ADDON, timeout=30) as reply:
        version = json.load(reply)["current_version"]
    path = directory / f"myeyes-{version['version']}.xpi"
    urllib.request.urlretrieve(version["file"]["url"], path)
    print(f"MyEyes! {version['version']} from AMO")
    return path


def shooter(directory: Path, report: str, args: argparse.Namespace) -> Path:
    directory.mkdir()
    (directory / "manifest.json").write_text(json.dumps(MANIFEST))
    (directory / "background.js").write_text(
        f"const REPORT = {json.dumps(report)};\nconst VIEWPORT = {json.dumps(args.viewport)};\n{BACKGROUND}")
    constants = {"HOST": urlsplit(args.url).hostname.removeprefix("www."), "HIDE": args.hide,
                 "SCROLL": args.scroll, "FULL": args.full,
                 "SETTLE_MS": int(args.settle * 1000), "VIDEO_AT": args.video_at}
    header = "".join(f"const {name} = {json.dumps(value)};\n" for name, value in constants.items())
    (directory / "content.js").write_text(f"(() => {{\n{header}{CONTENT}\n}})();")
    return directory


def shoot(name: str, xpi: Path | None, work: Path, args: argparse.Namespace) -> Path:
    """One headless run; returns the picture it wrote."""
    result: dict = {}
    got = threading.Event()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *arguments):
            del format, arguments

        def do_GET(self):
            # web-ext starts Firefox on this loopback address, which is what teardown() looks for
            self.send_response(302)
            self.send_header("Location", args.url)
            self.end_headers()

        def do_POST(self):
            result.update(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(204)
            self.end_headers()
            got.set()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    port = server.server_address[1]
    add_on = shooter(work / f"shooter-{name}", f"http://127.0.0.1:{port}/shot", args)
    width, height = args.viewport
    cmd = [str(args.web_ext), "run", "--source-dir", str(add_on), "--start-url", f"http://127.0.0.1:{port}/",
           "--firefox", args.firefox, "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery"]
    if xpi:
        profile = work / "profile"
        (profile / "extensions").mkdir(parents=True)
        shutil.copyfile(xpi, profile / "extensions" / f"{GUID}.xpi")
        cmd += ["--firefox-profile", str(profile)]
    else:
        # a machine policy may force-install MyEyes! into every profile (adr/0004): keep it from downloading
        cmd += [f"--pref=network.dns.localDomains={MYEYES_HOSTS}"]
    env = {**os.environ, "PATH": "/opt/homebrew/bin:" + os.environ.get("PATH", ""),
           "MOZ_HEADLESS_WIDTH": str(width + 100), "MOZ_HEADLESS_HEIGHT": str(height + 200)}
    log_path = work.parent / f"before-after-{name}.web-ext.log"
    with open(log_path, "w") as log:
        proc = subprocess.Popen(cmd, cwd=work, stdout=log, stderr=subprocess.STDOUT, start_new_session=True, env=env)
        try:
            ok = got.wait(args.timeout)
        finally:
            teardown(proc, port)
            server.shutdown()
    if not ok:
        sys.exit(f"{name}: no picture within {args.timeout} s, see {log_path}")
    log_path.unlink()
    info = result["info"]
    print(f"{name}: {json.dumps(info)}")
    if info["themed"] != bool(xpi) or any(a.startswith("MyEyes!") for a in info["addons"]) != bool(xpi):
        sys.exit(f"{name}: wrong picture, MyEyes! must be in the second run only")
    path = args.out / f"{args.name}-{name}.png"
    path.write_bytes(base64.b64decode(result["png"].split(",", 1)[1]))
    return path


def split(before: Path, after: Path, out: Path, credit: str) -> None:
    """Left half of `before`, right half of `after`, so one picture reads at any size."""
    with Image.open(before) as left, Image.open(after) as right:
        sheet = left.convert("RGB")
        width, height = sheet.size
        sheet.paste(right.convert("RGB").crop((width // 2, 0, width, height)), (width // 2, 0))
    draw = ImageDraw.Draw(sheet)
    draw.line([(width // 2, 0), (width // 2, height)], fill=ACCENT, width=4)
    unit = height / 800
    font = ImageFont.truetype(str(FONT), round(22 * unit))
    pad, margin = round(12 * unit), round(20 * unit)
    for text, x, anchor in (("Before", margin, 0.0), (credit, width / 2, 0.5), ("With MyEyes!", width - margin, 1.0)):
        length = draw.textlength(text, font=font) + 2 * pad
        start = x - anchor * length
        box = (start, height - margin - 44 * unit, start + length, height - margin)
        draw.rounded_rectangle(box, radius=round(22 * unit), fill=BG, outline=ACCENT, width=2)
        draw.text((start + length / 2, height - margin - 22 * unit), text, fill=INK, font=font, anchor="mm")
    sheet.save(out, optimize=True)


def size(text: str) -> tuple[int, int]:
    width, height = text.lower().split("x")
    return int(width), int(height)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("url")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--name", default="page")
    parser.add_argument("--viewport", type=size, default=(1280, 800), help="CSS pixels, default 1280x800")
    parser.add_argument("--scroll", type=int, default=0, help="shoot the viewport this far down the page")
    parser.add_argument("--full", action="store_true", help="shoot the whole page at a quarter of the size")
    parser.add_argument("--hide", action="append", default=[], metavar="SELECTOR",
                        help="CSS selector of something to leave out of both pictures, e.g. a sign-up pop-up")
    parser.add_argument("--jpeg", action="store_true", help="write JPEG, for photo-heavy pages (a fraction of the size)")
    parser.add_argument("--settle", type=float, default=8.0, help="seconds to wait after scrolling back")
    parser.add_argument("--video-at", type=float, default=1.0, help="second every video is stopped at")
    parser.add_argument("--timeout", type=int, default=150)
    parser.add_argument("--xpi", type=Path, help="default: the current release on AMO")
    parser.add_argument("--web-ext", type=Path, default=REPO / "node_modules/.bin/web-ext")
    parser.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else "firefox")
    args = parser.parse_args()
    if not args.web_ext.exists():
        sys.exit(f"no web-ext at {args.web_ext}: run npm install, or pass --web-ext")
    args.web_ext = args.web_ext.absolute()
    args.out.mkdir(parents=True, exist_ok=True)
    args.out = args.out.absolute()
    with tempfile.TemporaryDirectory(prefix="before-after-") as scratch:
        work = Path(scratch)
        xpi = args.xpi.absolute() if args.xpi else released_xpi(work)
        before = shoot("before", None, work, args)
        after = shoot("after", xpi, work, args)
    pictures = [before, after]
    if not args.full:
        credit = urlsplit(args.url).hostname.removeprefix("www.")
        pictures.append(args.out / f"{args.name}-before-after.png")
        split(before, after, pictures[-1], credit)
    if args.jpeg:
        for path in pictures:
            with Image.open(path) as picture:
                picture.convert("RGB").save(path.with_suffix(".jpg"), quality=90, subsampling=0, optimize=True)
            path.unlink()


if __name__ == "__main__":
    main()
