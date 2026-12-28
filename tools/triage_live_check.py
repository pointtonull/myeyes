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

The CSS background path (dynamic-theme/image.ts, a 32 px sample: adr/0003) is a different code path
from <img> triage. `--background` puts the image under test as the `background-image` of a <div> (from
a stylesheet rule, so it can be overlaid) and reports what the theme did to it: `invert` (the image
was swapped for an inverted copy), `overlay` (kept, under a dark box-shadow, shown again on hover) or
`none`. `--image-file` serves a local file same-origin instead of fetching a URL:

    python3 tools/triage_live_check.py --background --image-file bottles.png --size 330x257 --expect overlay
    python3 tools/triage_live_check.py --background --image-file chart.png --size 330x186 --expect invert

More cases (adr/0005):
  --inline-background   the image as an inline style, not a stylesheet rule: the theme marks the element
                        (`overlayMark`) instead of overlaying a selector. `--inline-property background`
                        uses the shorthand; `--restyle` then sets it to `none` and checks the overlay went.
  --hang                the image request never answers, so the verdict stays `pending` (`--expect pending`).
  --delay N --fail      the image request answers 404 after N seconds: a failed load, so `pending` must clear (`--expect none`).
  --delay N --fillers 310
                        the image answers after N seconds, once 310 other images have used up the page's 300-image
                        cap: the late image must not keep `pending` (`--expect none`; give `--settle` more than N).
  --lose-fetch          the image answers its first request (the page's own) and never the second (the extension's
                        background fetch), so it needs `--cross-origin` (only a cross-origin image is fetched through
                        the background). `pending` must clear once the analysis times out (`--expect none`, `--settle` 30).
  --lazy-swap MS        a lazy-loaded tile (adr/0005, amendment): an inline background on /placeholder.svg (a near-white
                        gradient SVG), switched to the image after MS ms; exits 1 unless the photo is what ends up painted.
                        `--placeholder-delay 3` makes the placeholder's verdict arrive after the photo's.
                        `--swap-batches` makes the swap one of three style changes of one frame (three mutation batches),
                        as when a page restyles other elements around it: the swap must still be seen.
  --cross-origin        serve the image as http://localhost:PORT/..., another origin than the page's 127.0.0.1. The
                        extension refuses that fetch (http, local name: shouldIgnoreCors), so use a COPY of the build whose
                        shouldIgnoreCors starts with `return false;` (`--build-dir`): never the real build.
  --reveal              also hover the subject (after the intent delay) and Tab to it, and print the filter /
                        box-shadow at each step; exits 1 unless it is lifted on hover and focus and back after.
  --expect-clip INSET   the white bands a site pads a photo with (adr/0021): exits 1 unless the subject's computed
                        clip-path is this, e.g. `--image-file padded.jpeg --size 466x411 --expect none
                        --expect-clip 'inset(0% 26.563%)'`, or `none` for a photo with no bands
  --expect dim|glare|overlay|invert|none|pending
An SVG (--image-file logo.svg, or a cross-origin --image URL) takes the SVG path of the triage.
A cross-origin test needs a real public https URL: the theme's fetch refuses http, IP hosts, ports and
local names (utils/network.ts shouldIgnoreCors), so a local server can only stand in for same-origin.

Needs: a Firefox debug build (`npm run debug -- --firefox`, i.e. build/debug/firefox), the
devDependency web-ext (`npm install`) and Firefox itself. Python standard library only.

Reading the result: the control must say `invert`, else the harness is broken (the theme did not
run). A verdict of `null` means no treatment ("none"): the extension drops the attribute then, so
the page waits a few seconds after the control's verdict before it reports.
"""
import argparse
import json
import mimetypes
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from live_check_teardown import NO_RELEASE_PREF, RELEASE_FOUND, teardown

REPO = Path(__file__).resolve().parent.parent
FIREFOX_MAC = "/Applications/Firefox.app/Contents/MacOS/firefox"
PORT_MARK = "__PORT__"  # in the page, replaced by the server's port when it serves the page
GMAIL_LOGO ="https://ssl.gstatic.com/ui/v1/icons/mail/rfr/logo_gmail_lockup_default_2x_r7.png"

PAGE = """<!doctype html><meta charset=utf-8><title>triage live check</title>
<body style="background:#fff;color:#222;font:16px sans-serif;padding:24px">
<p>Image under test:</p>
%(subject)s
<p>Control (same-origin black logo on transparency):</p>
<img id=control src="/control.png" width=64 height=64>
%(fillers)s
<script>
const ids = ['subject', 'control'];
const t0 = performance.now();
%(swap)s
const state = () => Object.fromEntries(ids.map((id) => {
    const el = document.getElementById(id);
    const cs = getComputedStyle(el);
    return [id, {verdict: el.getAttribute('data-myeyes-image'), filter: cs.filter, clipPath: cs.clipPath,
                 complete: el.complete, natural: [el.naturalWidth, el.naturalHeight],
                 backgroundImage: cs.backgroundImage.slice(0, 80), boxShadow: cs.boxShadow,
                 overlayMark: el.hasAttribute('data-myeyes-overlay'), revealed: el.hasAttribute('data-myeyes-reveal'),
                 inlineBgImageMark: el.hasAttribute('data-darkreader-inline-bgimage'),
                 inlineBgImageVar: el.style.getPropertyValue('--darkreader-inline-bgimage').slice(0, 80)}];
}));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// what the pointer resting on the subject, then Tab focus landing on it, do to it (inject/hover-reveal)
async function revealChecks() {
    const el = document.getElementById('subject');
    const out = {};
    // a tile with `pointer-events: none` (--lazy-swap) is never the pointer's target: its link is
    const target = document.getElementById('wrap') || el;
    const at = (node) => { const r = node.getBoundingClientRect(); return {clientX: r.left + r.width / 2, clientY: r.top + r.height / 2}; };
    const pointer = (type, where) => target.dispatchEvent(new PointerEvent(type, {bubbles: true, ...at(where)}));
    pointer('pointerover', el);
    await sleep(150);
    out.hoverBeforeIntent = state().subject;
    await sleep(500);
    out.hover = state().subject;
    pointer('pointerout', el);
    await sleep(100);
    out.afterLeave = state().subject;
    const caption = document.getElementById('caption');
    if (caption) {  // the pointer enters the link beside the tile, then moves onto it and off again
        pointer('pointerover', caption);
        await sleep(500);
        out.besideTile = state().subject;
        pointer('pointermove', el);
        await sleep(500);
        out.movedOnTile = state().subject;
        pointer('pointermove', caption);
        await sleep(100);
        out.movedOffTile = state().subject;
        pointer('pointerout', caption);
        await sleep(100);
    }
    el.setAttribute('tabindex', '0');
    el.focus({focusVisible: true});
    await sleep(600);
    out.focus = state().subject;
    el.blur();
    await sleep(100);
    out.afterBlur = state().subject;
    return out;
}
let seen = 0;
const timer = setInterval(async () => {
    const s = state();
    if (s.control.verdict && !seen) { seen = performance.now(); }
    if ((seen && performance.now() - seen > %(settle)d) || performance.now() - t0 > %(limit)d) {
        clearInterval(timer);
        const reveal = %(reveal)s ? await revealChecks() : null;
        let restyled = null;
        if (%(restyle)s) {  // the page swaps the photo for no image: its overlay must go
            document.getElementById('subject').style.backgroundImage = 'none';
            await sleep(2000);
            restyled = state().subject;
        }
        fetch('/report', {method: 'POST', body: JSON.stringify({
            images: s, reveal, restyled,
            theme: {mode: document.documentElement.getAttribute('data-darkreader-mode'),
                    scheme: document.documentElement.getAttribute('data-darkreader-scheme'),
                    triageSheet: !!document.querySelector('style.darkreader--myeyes-images'),
                    bodyBg: getComputedStyle(document.body).backgroundColor},
            waitedMs: Math.round(performance.now() - t0)})});
    }
}, 500);
</script>
"""

SUBJECT_IMG = '<img id=subject src="%(image)s" width=%(width)d height=%(height)d>'
# a rule from a stylesheet (not an inline style): only then can the theme overlay the element
SUBJECT_BACKGROUND = """<style>#subject { width: %(width)dpx; height: %(height)dpx; background: url("%(image)s") no-repeat 0 0; }</style>
<div id=subject></div>"""
# the same, as an inline style (an element with no selector to overlay: it gets marked instead)
SUBJECT_INLINE = """<div id=subject style="width: %(width)dpx; height: %(height)dpx; %(prop)s: url('%(image)s'); background-repeat: no-repeat"></div>"""
# a lazy-loaded tile: an inline background on the placeholder first, the photo a moment later (--lazy-swap),
# with no pointer events of its own and inside a link, as the real ones are (the pointer lands on the link)
SUBJECT_LAZY = """<a id=wrap href="#" style="display: inline-block"><div id=subject style="width: %(width)dpx; height: %(height)dpx; background-image: url('/placeholder.svg'); background-size: cover; background-repeat: no-repeat; pointer-events: none"></div><span id=caption style="display: block">caption</span></a><i id=noise style="display: none"></i>"""
SWAP_JS = "setTimeout(() => { document.getElementById('subject').style.backgroundImage = \"url('%(image)s')\"; }, %(ms)d);"
# --swap-batches: the swap is the middle one of three style changes in one task, each a mutation batch of its own
# (an `await` lets the observer deliver the batch before the next change): the theme's attribute observer is called
# three times within a frame, and its throttle used to keep only the last call's mutations, so the swap was never seen.
SWAP_BATCHES_JS = """setTimeout(async () => {
  const noise = document.getElementById('noise');
  noise.style.opacity = '0.99'; await null;
  document.getElementById('subject').style.backgroundImage = "url('%(image)s')"; await null;
  noise.style.opacity = '1';
}, %(ms)d);"""
OVERLAY_SHADOW = "rgba(0, 0, 0, 0.6)"  # utils/image-triage OVERLAY_SHADOW


def background_treatment(subject: dict, original: str) -> str:
    """What the theme did to a CSS background: invert (swapped for another image), overlay (dark box-shadow) or none."""
    if OVERLAY_SHADOW in subject["boxShadow"]:
        return "overlay"
    if original not in subject["backgroundImage"]:
        return "invert"
    return "none"


# what Firefox for Android sends; `Mobile` is what utils/platform isMobile reads (a tablet says `Tablet` and is not mobile)
ANDROID_UA = "Mozilla/5.0 (Android 15; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0"


def mobile_problems(report: dict) -> list[str]:
    """What is wrong with a fresh install on a phone (--mobile): the theme must run, tameImages must be off."""
    problems = []
    if not report["theme"]["mode"]:
        problems.append("the theme did not run (no data-darkreader-mode), so this says nothing about tameImages")
    if report["theme"]["triageSheet"]:
        problems.append("the image triage sheet is on: tameImages did not start off")
    for name, state in report["images"].items():
        if state["verdict"]:
            problems.append(f"{name} got the verdict {state['verdict']!r}")
    return problems


def reveal_problems(reveal: dict) -> list[str]:
    """What is wrong with the hover/Tab reveal (inject/hover-reveal): hidden until the intent delay
    is over, shown while hovered or focused, hidden again once the pointer or the focus leaves."""
    wanted = {"hoverBeforeIntent": False, "hover": True, "afterLeave": False,
              "besideTile": False, "movedOnTile": True, "movedOffTile": False,  # --lazy-swap: a link with a caption under the tile
              "focus": True, "afterBlur": False}
    return [f"{step}: revealed={reveal[step]['revealed']}, wanted {want}" for step, want in wanted.items()
            if step in reveal and reveal[step]["revealed"] != want]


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


# what a lazy loader shows first: an opaque near-white gradient with a faint picture icon (a light graphic, not a photo)
PLACEHOLDER_SVG = (b'<svg width="188" height="188" viewBox="0 0 188 188" fill="none" xmlns="http://www.w3.org/2000/svg">'
                   b'<defs><linearGradient id="g" x1="188" y1="94" x2="0" y2="94" gradientUnits="userSpaceOnUse">'
                   b'<stop offset="0.26" stop-color="#F8F8F8"/><stop offset="0.51" stop-color="white"/>'
                   b'<stop offset="0.71" stop-color="#F8F8F8"/></linearGradient></defs>'
                   b'<rect width="188" height="188" fill="url(#g)"/>'
                   b'<path d="M75 107L83 94L91 102L102 86L113 107H75Z" fill="#DBDBDB" fill-opacity="0.5"/>'
                   b'<circle cx="87" cy="82" r="4" fill="#DBDBDB" fill-opacity="0.5"/></svg>')


def serve(page: str, report: dict, got: threading.Event, image_file: Path | None = None, hang: bool = False,
          delay: float = 0, fail: bool = False, lose_fetch: bool = False, placeholder_delay: float = 0) -> ThreadingHTTPServer:
    """`hang`: never answer a request for the image, so it never finishes loading (stays 'pending').
    `delay`: answer it only after this many seconds; `fail`: with a 404. `lose_fetch`: answer the first
    request (the page's own) and never a later one (the extension's background fetch).
    `placeholder_delay`: seconds /placeholder.svg (the lazy-loading stand-in, --lazy-swap) waits."""
    control = control_png()
    subject = image_file.read_bytes() if image_file else b""
    subject_type = (mimetypes.guess_type(image_file.name)[0] if image_file else None) or "application/octet-stream"
    subject_requests = 0

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):  # silence the per-request log
            pass

        def _send(self, body: bytes, ctype: str, no_store: bool = False):
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            if no_store:  # else the background's fetch could be answered from the cache, not by the server
                self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            nonlocal subject_requests
            if self.path.split("?")[0] == "/control.png":  # the fillers are /control.png?n=...
                self._send(control, "image/png")
            elif self.path.split("?")[0] == "/placeholder.svg":
                time.sleep(placeholder_delay)
                self._send(PLACEHOLDER_SVG, "image/svg+xml")
            elif self.path.startswith("/subject") and image_file:
                subject_requests += 1
                if hang or (lose_fetch and subject_requests > 1):
                    time.sleep(600)
                time.sleep(delay)
                if fail:
                    self.send_error(404)
                else:
                    self._send(subject, subject_type, no_store=lose_fetch)
            else:  # the page: its port is only known now (--cross-origin points the image at this server's other name)
                self._send(page.replace(PORT_MARK, str(server.server_address[1])).encode(), "text/html; charset=utf-8")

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
    ap.add_argument("--image-file", type=Path, help="serve this local image same-origin as the image under test (instead of --image)")
    ap.add_argument("--background", action="store_true", help="test the image as a CSS background-image (dynamic-theme/image.ts), not an <img>")
    ap.add_argument("--inline-background", action="store_true", help="like --background, but as an inline style (no selector to overlay: the theme marks the element)")
    ap.add_argument("--inline-property", default="background-image", choices=["background-image", "background"], help="the inline style property for --inline-background (default: background-image)")
    ap.add_argument("--restyle", action="store_true", help="after the verdict, set the subject's inline background-image to none and report whether its overlay went (--inline-background)")
    ap.add_argument("--hang", action="store_true", help="the server never answers for the image (needs --image-file), so it never finishes loading and stays 'pending'")
    ap.add_argument("--delay", type=float, default=0, help="seconds the server waits before answering for the image (needs --image-file)")
    ap.add_argument("--fail", action="store_true", help="the server answers 404 for the image, after --delay (needs --image-file): a failed load")
    ap.add_argument("--fillers", type=int, default=0, help="N extra tiny distinct images after the control, to use up the 300-image cap (310 does)")
    ap.add_argument("--lose-fetch", action="store_true", help="the server answers the image once and then never: the extension's background fetch is lost (needs --cross-origin)")
    ap.add_argument("--cross-origin", action="store_true", help="serve the --image-file as http://localhost:PORT/..., another origin than the page, so it is fetched through the background (needs a build copy with shouldIgnoreCors patched)")
    ap.add_argument("--lazy-swap", type=int, metavar="MS", help="a lazy-loaded tile: inline background on /placeholder.svg, switched to the image under test after MS ms (needs --image-file; give --settle more than MS/1000)")
    ap.add_argument("--swap-batches", action="store_true", help="with --lazy-swap: make the swap one of three style changes of one frame, each its own mutation batch (the page restyles other elements around it)")
    ap.add_argument("--placeholder-delay", type=float, default=0, help="seconds the server waits before answering for /placeholder.svg (--lazy-swap): a slow placeholder is analysed after the photo")
    ap.add_argument("--settle", type=int, default=6, help="seconds to wait after the control's verdict before reporting (default 6)")
    ap.add_argument("--reveal", action="store_true", help="after the verdict, hover then Tab-focus the image and report what changed (inject/hover-reveal)")
    ap.add_argument("--mobile", action="store_true", help="present a Firefox for Android user agent: a fresh install must start with tameImages off (adr/0019), so the theme runs but nothing is dimmed or inverted. No verdict ever comes, so the page waits out its limit: give --timeout 50")
    ap.add_argument("--console", action="store_true", help="print the extension's own console lines (DARK READER ...: why a verdict, what failed)")
    ap.add_argument("--expect", choices=["invert", "dim", "glare", "overlay", "pending", "none"], help="exit 1 unless the image gets this treatment (overlay: --background only)")
    ap.add_argument("--expect-clip", metavar="INSET", help="exit 1 unless the subject's clip-path is this ('none' for no clip; else the computed value, e.g. 'inset(0% 15.8%)'): white bands hidden (adr/0021)")
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None, help="Firefox binary (default: web-ext's own lookup)")
    ap.add_argument("--timeout", type=int, default=120, help="seconds to wait for the report")
    args = ap.parse_args()

    width, height = (int(n) for n in args.size.lower().split("x"))
    web_ext = REPO / "node_modules/.bin/web-ext"
    if not (args.build_dir / "manifest.json").exists() or not web_ext.exists():
        print(f"need a debug build in {args.build_dir} and web-ext ({web_ext}): npm install && npm run debug -- --firefox", file=sys.stderr)
        return 2

    if args.image_file and not args.image_file.is_file():
        print(f"no such file: {args.image_file}", file=sys.stderr)
        return 2
    for flag, used in (("--hang", args.hang), ("--delay", args.delay), ("--fail", args.fail), ("--lose-fetch", args.lose_fetch), ("--cross-origin", args.cross_origin)):
        if used and not args.image_file:
            print(f"{flag} needs --image-file", file=sys.stderr)
            return 2
    if args.lose_fetch and not args.cross_origin:
        print("--lose-fetch needs --cross-origin (a same-origin image is read without the background)", file=sys.stderr)
        return 2
    if args.lazy_swap is not None and not args.image_file:
        print("--lazy-swap needs --image-file", file=sys.stderr)
        return 2
    background = args.background or args.inline_background or args.lazy_swap is not None
    image = f"/subject{args.image_file.suffix}" if args.image_file else args.image
    if args.cross_origin:
        image = f"http://localhost:{PORT_MARK}{image}"
    template = (SUBJECT_LAZY if args.lazy_swap is not None else SUBJECT_INLINE if args.inline_background
                else SUBJECT_BACKGROUND if background else SUBJECT_IMG)
    subject = template % {"image": image, "width": width, "height": height, "prop": args.inline_property}
    swap = (SWAP_BATCHES_JS if args.swap_batches else SWAP_JS) % {"image": image, "ms": args.lazy_swap} if args.lazy_swap is not None else ""
    fillers = "".join(f'<img src="/control.png?n={n}" width=8 height=8>' for n in range(args.fillers))
    page = PAGE % {"subject": subject, "limit": (args.timeout - 20) * 1000, "settle": args.settle * 1000, "fillers": fillers,
                   "reveal": "true" if args.reveal else "false", "restyle": "true" if args.restyle else "false", "swap": swap}
    report: dict = {}
    got = threading.Event()
    server = serve(page, report, got, args.image_file, args.hang, args.delay, args.fail, args.lose_fetch, args.placeholder_delay)
    url = f"http://127.0.0.1:{server.server_address[1]}/"

    cmd = [str(web_ext), "run", "--source-dir", str(args.build_dir), "--start-url", url,
           "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery", NO_RELEASE_PREF]
    if args.console:
        cmd += ["--pref=devtools.console.stdout.content=true"]
    if args.mobile:
        cmd += [f"--pref=general.useragent.override={ANDROID_UA}"]
    if args.firefox:
        cmd += ["--firefox", args.firefox]
    log_path = Path(tempfile.mkdtemp(prefix="triage-live-check-")) / "web-ext.log"
    with open(log_path, "w") as log:
        # its own process group, so one signal takes down web-ext and the Firefox it started
        proc = subprocess.Popen(cmd, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            ok = got.wait(args.timeout)
        finally:
            released = teardown(proc, server.server_address[1])  # web-ext, any Firefox that escaped it, its profile
            server.shutdown()
    if released:
        print(RELEASE_FOUND, file=sys.stderr)
        return 1

    if args.console:
        for line in log_path.read_text(errors="replace").splitlines():
            if "DARK READER" in line:
                print(line[:300], file=sys.stderr)
    if not ok:
        print(f"no report within {args.timeout} s: see {log_path}", file=sys.stderr)
        return 1
    if background:
        report["background_treatment"] = background_treatment(report["images"]["subject"], image)
    print(json.dumps(report, indent=1))
    if report["reveal"]:
        print("reveal steps (the subject's filter / box-shadow while the pointer and Tab focus come and go):")
        for step, state in report["reveal"].items():
            print(f"  {step:18} revealed={state['revealed']!s:5} filter={state['filter']!r:12} boxShadow={state['boxShadow'][:40]!r}")
        problems = reveal_problems(report["reveal"])
        if problems:
            print("reveal problems: " + "; ".join(problems), file=sys.stderr)
            return 1
    if report["restyled"]:
        after = report["restyled"]
        print(f"after the inline background was set to none: overlayMark={after['overlayMark']} boxShadow={after['boxShadow'][:40]!r}")
        if after["overlayMark"] or after["boxShadow"] != "none":
            print("restyle problem: the overlay stayed on an element with no background image", file=sys.stderr)
            return 1
    if args.lazy_swap is not None:
        painted = report["images"]["subject"]["backgroundImage"]
        print(f"after the placeholder was swapped for the photo: backgroundImage={painted!r}")
        if f"/subject{args.image_file.suffix}" not in painted:
            print("lazy-swap problem: the photo is not what is painted (the placeholder's replacement stayed over it: a late verdict, or a swap the theme never saw)", file=sys.stderr)
            return 1
    if args.mobile:
        problems = mobile_problems(report)
        if problems:
            print("mobile problems: " + "; ".join(problems), file=sys.stderr)
            return 1
        print("mobile: the theme ran and nothing was dimmed or inverted (tameImages started off)")
        return 0
    if not report["theme"]["triageSheet"] or report["images"]["control"]["verdict"] != "invert":
        print("harness problem: the theme or triage did not run (the control should be inverted)", file=sys.stderr)
        return 1
    if args.expect:
        got_treatment = report["background_treatment"] if background else (report["images"]["subject"]["verdict"] or "none")
        if got_treatment != args.expect:
            print(f"expected {args.expect}, got {got_treatment}", file=sys.stderr)
            return 1
    if args.expect_clip:
        got_clip = report["images"]["subject"]["clipPath"]
        print(f"clip-path of the subject: {got_clip!r}")
        if got_clip != args.expect_clip:
            print(f"expected clip-path {args.expect_clip!r}, got {got_clip!r}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
