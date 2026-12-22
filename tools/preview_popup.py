#!/usr/bin/env python3
"""Screenshot the MyEyes! popup by rendering it as a NORMAL web page.

FoxMCP can't high-res capture the extension's own moz-extension:// pages (no
content script on privileged pages). Work around it: inject a mock `chrome`
(+ a mock ExtensionData built from the real defaults, and getMessage backed by
the built locale) ahead of the popup bundle, serve build/debug/firefox over
HTTP so the popup renders as a plain page, and let FoxMCP shoot it full-res.

    python3 tools/preview_popup.py            # -> shots/popup_preview*.png
    python3 tools/preview_popup.py --out DIR --wait 3
    # Firefox for Android: the popup as a WIDTH px phone page; fails if a control
    # sticks out or the pane runs under the report button (emulated, not a real phone;
    # a busy Mac may need a longer --wait)
    python3 tools/preview_popup.py --mobile 360
    # named-themes states: mock data scenario + clicks before the capture
    python3 tools/preview_popup.py --scenario modified --click .me-card--theme --name theme_menu
    python3 tools/preview_popup.py --scenario named --click .me-default__value --name default_menu
    python3 tools/preview_popup.py --scenario named --click .me-card--theme \
        --click "text=New theme" --name save_as   # "text=…" clicks the button containing …
    # keyboard and pointer steps, for controls that are not buttons; edits to
    # settings are applied and shown (the mock plays the background's part)
    python3 tools/preview_popup.py --scenario named --click .me-more \
        --click "key:.hue-range__handle--to|End" \
        --click "drag:.hue-range__handle--from|-60" --name hue_range

Needs: a debug build (build/debug/firefox), the running FoxMCP Firefox, Pillow
(run with ~/.virtualenvs/p3/bin/python), and ~/bin/foxmcp.screenshot.

A Chrome build works too (--build build/debug/chrome-mv3). "focused" stands for
whatever has the keyboard: --click "key:focused|Escape".

No focus stealing: the page is shot from a BACKGROUND tab, so your Firefox tab
and window are left alone (checked: the active tab never changes during a run).
Firefox clamps a background tab's timers to >= 1 s, so the page's own mock and
click steps hop through a MessageChannel instead of setTimeout. `--active`
shoots from an active tab (it flips your current tab for a few seconds) and is
only a fallback if a page ever fails to paint in the background.

Anyone else (no FoxMCP): `--serve` — or simply no ~/bin/foxmcp.screenshot —
skips the capture, serves the same page and prints its URL; open that in any
browser (or hand it to an agent's browser tool) and screenshot the popup, then
Ctrl-C. The scenario and --click steps still apply. See CONTRIBUTE.md.
"""
import argparse
import http.server
import json
import os
import signal
import socket
import socketserver
import subprocess
import sys
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, "..", "build", "debug", "firefox")
POPUP_HTML = os.path.join(BUILD, "ui", "popup", "index.html")
PREVIEW_NAME = "preview.html"
MOBILE_NAME = "preview_mobile.html"

# --- mock ExtensionData, mirroring src/defaults.ts DEFAULT_SETTINGS -----------
THEME = {
    "mode": 1, "brightness": 100, "contrast": 100, "grayscale": 0, "sepia": 0,
    "useFont": False, "fontFamily": "Open Sans", "textStroke": 0,
    "engine": "dynamicTheme", "stylesheet": "",
    "darkSchemeBackgroundColor": "#181a1b", "darkSchemeTextColor": "#e8e6e3",
    "lightSchemeBackgroundColor": "#dcdad7", "lightSchemeTextColor": "#181a1b",
    "scrollbarColor": "", "selectionColor": "auto", "styleSystemControls": False,
    "lightColorScheme": "Default", "darkColorScheme": "Default", "immediateModify": False,
}
COLORSCHEME = {
    "light": {
        "Default": {"backgroundColor": "#dcdad7", "textColor": "#181a1b"},
        "Catppuccin": {"backgroundColor": "#eff1f5", "textColor": "#4c4f69"},
    },
    "dark": {
        "Default": {"backgroundColor": "#181a1b", "textColor": "#e8e6e3"},
        "Catppuccin": {"backgroundColor": "#1e1e2e", "textColor": "#cdd6f4"},
        "Deep Ocean": {"backgroundColor": "#00222b", "textColor": "#a9b4b4"},
    },
}
SETTINGS = {
    "schemeVersion": 0, "enabled": True, "fetchNews": False, "theme": THEME,
    "presets": [], "customThemes": [], "defaultThemeId": "default", "siteTweaks": [],
    "enabledByDefault": True,
    "enabledFor": [], "disabledFor": [], "changeBrowserTheme": False,
    "syncSettings": True, "syncSitesFixes": False,
    "automation": {"enabled": False, "mode": "", "behavior": "OnOff"},
    "time": {"activation": "18:00", "deactivation": "9:00"},
    "location": {"latitude": None, "longitude": None},
    "previewNewDesign": True, "previewNewestDesign": False, "enableForPDF": True,
    "enableForProtectedPages": False, "enableContextMenus": False, "detectDarkTheme": True,
}
MOCK_DATA = {
    "isEnabled": True, "isReady": True, "isAllowedFileSchemeAccess": False,
    "settings": SETTINGS, "news": [], "colorScheme": COLORSCHEME,
    "shortcuts": {"addSite": "Alt+Shift+A", "cycleSiteTheme": "Alt+Shift+T"},
    "forcedScheme": None,
    "activeTab": {"url": "https://example.com/", "id": 1, "documentId": "d1",
                  "isProtected": False, "isInjected": True, "isInDarkList": False,
                  "isDarkThemeDetected": False},
    "uiHighlights": [],
}

SCENARIOS = ("plain", "named", "modified", "engine", "custom", "disabled", "enabled", "dark", "parked")


def mock_data(scenario="plain"):
    """MOCK_DATA for a scenario (example.com is the active tab):

    plain     no saved themes, site follows the built-in Dynamic default
    named     3 saved themes, site pinned to Night, default = Warm sepia
    modified  named + unsaved tweaks forked from Night (Custom lit, dot on Night)
    engine    site set to plain Filter+ (Filter+ card lit)
    custom    site has its own tweaks on the built-in default (Custom · Dynamic)
    disabled  MyEyes never darkens the site (Disabled pill)
    enabled   MyEyes always darkens the site (Enabled pill)
    dark      Auto on an already-dark page (Auto · already dark)
    parked    on Filter+ with Custom tweaks parked (Custom card: restore)
    """
    data = json.loads(json.dumps(MOCK_DATA))
    settings = data["settings"]
    if scenario == "engine":
        settings["customThemes"] = [
            {"url": ["example.com"], "kind": "engine", "theme": {**THEME, "engine": "cssFilter"}},
        ]
    if scenario == "custom":
        settings["customThemes"] = [
            {"url": ["example.com"], "baseId": "default", "theme": {**THEME, "contrast": 120, "sepia": 15}},
        ]
    if scenario == "disabled":
        settings["disabledFor"] = ["example.com"]
    if scenario == "enabled":
        settings["enabledFor"] = ["example.com"]
    if scenario == "dark":
        data["activeTab"]["isDarkThemeDetected"] = True
    if scenario == "parked":
        settings["customThemes"] = [
            {"url": ["example.com"], "kind": "engine", "theme": {**THEME, "engine": "cssFilter"}},
        ]
        settings["siteTweaks"] = [
            {"url": ["example.com"], "baseId": "default", "theme": {**THEME, "contrast": 120, "sepia": 15}},
        ]
    if scenario in ("named", "modified"):
        settings["presets"] = [
            {"id": "night", "name": "Night", "urls": ["example.com"],
             "theme": {**THEME, "brightness": 85, "contrast": 110}},
            {"id": "sepia", "name": "Warm sepia", "urls": [],
             "theme": {**THEME, "sepia": 35}},
            {"id": "reading", "name": "Reading", "urls": [],
             "theme": {**THEME, "engine": "cssFilter"}},
        ]
        settings["defaultThemeId"] = "sepia"
    if scenario == "modified":
        settings["customThemes"] = [
            {"url": ["example.com"], "baseId": "night",
             "theme": {**THEME, "brightness": 85, "contrast": 125, "sepia": 10}},
        ]
    return data


# --mobile: Firefox for Android's user agent (utils/platform's isMobile looks for "mobile")
MOBILE_SCRIPT = """
<script>
Object.defineProperty(navigator, 'userAgent', {get: function() {
  return 'Mozilla/5.0 (Android 14; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0';
}});
Object.defineProperty(navigator, 'userAgentData', {get: function() {}});
</script>
"""

# --mobile: the phone screen is an iframe, so media queries and vw follow its width
MOBILE_PAGE = """<!DOCTYPE html>
<html><head><meta charset="utf-8" /><meta name="darkreader-lock" /></head>
<body style="margin:0;background:#15152f">
<iframe src="{name}" style="border:0;display:block;height:900px;width:{width}px"></iframe>
</body></html>
"""

# (darkreader-lock: an installed MyEyes! must not re-theme the popup we are shooting)
MOCK_SCRIPT = """
<meta name="darkreader-lock" />
<style>html:not(.mobile){{background:#15152f}}
html:not(.mobile) body{{margin:0 !important}}
/* the transform keeps fixed overlays inside the popup's box, as its own window does */
body{{transform:translateZ(0)}}</style>
<script>
function meShowErr(msg, stack) {{
  var p = document.createElement('pre');
  p.style.cssText = 'color:#f88;white-space:pre-wrap;font-size:12px;padding:8px;position:relative;z-index:9';
  p.textContent = 'ERROR: ' + msg + '\\n' + (stack || '');
  (document.body || document.documentElement).appendChild(p);
}}
// what the popup asked the browser to do (open a tab, ask, close), shown below it
function meShowCall(call) {{
  var p = document.createElement('pre');
  p.style.cssText = 'color:#9a94c8;white-space:pre-wrap;word-break:break-all;width:30rem;font-size:11px;padding:4px 8px';
  p.textContent = call;
  document.body.appendChild(p);
}}
window.close = function() {{ meShowCall('window.close()'); }};
var _ce = console.error;
console.error = function() {{
  try {{ meShowErr('console.error: ' + Array.prototype.map.call(arguments, function(a) {{ return (a && a.stack) || String(a); }}).join(' ')); }} catch (e) {{}}
  return _ce.apply(console, arguments);
}};
window.addEventListener('error', function(e) {{ meShowErr(e.message || e.error, e.error && e.error.stack); }});
window.addEventListener('unhandledrejection', function(e) {{
  var r = e.reason || {{}}; meShowErr('UNHANDLED: ' + (r.message || r), r.stack);
}});
var CLICKS = {clicks};
function meClickTarget(sel) {{
  // whatever has the keyboard: ":focus" may match nothing in a background tab
  if (sel === 'focused') {{ return document.activeElement; }}
  if (sel.indexOf('text=') === 0) {{
    var text = sel.slice(5);
    return Array.prototype.find.call(document.querySelectorAll('button'), function(b) {{
      return b.textContent.indexOf(text) >= 0;
    }});
  }}
  return document.querySelector(sel);
}}
// Timing. The default capture is a BACKGROUND tab (so the user's Firefox is not
// disturbed), and Firefox clamps a background tab's setTimeout to >= 1 s: the
// mock's hops (a setTimeout 0 each) and the steps below would take seconds each.
// So they hop through a MessageChannel instead, which is not clamped.
var meChannel = new MessageChannel();
var meHops = [];
meChannel.port1.onmessage = function() {{ var hop = meHops.shift(); if (hop) {{ hop(); }} }};
function meDefer(fn) {{ meHops.push(fn); meChannel.port2.postMessage(0); }}
// resolves with find()'s first truthy result, or null after `ms`
function meWaitFor(find, ms) {{
  return new Promise(function(resolve) {{
    var end = performance.now() + (ms || 4000);
    (function look() {{
      var found = find();
      if (found) {{ resolve(found); }} else if (performance.now() >= end) {{ resolve(null); }} else {{ meDefer(look); }}
    }})();
  }});
}}
function meSettle(ms) {{
  var end = performance.now() + ms;
  return meWaitFor(function() {{ return performance.now() >= end; }}, ms + 1000);
}}
// "key:SELECTOR|Key" focuses SELECTOR and sends it a keydown for Key (bubbling,
// like a real key press), e.g. "key:.dropdown__selected|Enter"; "drag:SELECTOR|DX"
// presses the pointer on SELECTOR's centre, moves it DX px sideways (negative =
// left) and releases it, e.g. "drag:.hue-range__handle--to|-60"; anything else
// is a click on that selector (or "text=…": the button containing it).
async function meStep(sel) {{
  var kind = sel.indexOf('key:') === 0 ? 'key' : sel.indexOf('drag:') === 0 ? 'drag' : 'click';
  var parts = (kind === 'click' ? sel : sel.slice(kind.length + 1)).split('|');
  var el = await meWaitFor(function() {{ return meClickTarget(parts[0]); }});
  if (!el) {{ meShowErr('harness: nothing matches ' + parts[0]); return; }}
  if (kind === 'key') {{
    el.focus();
    el.dispatchEvent(new KeyboardEvent('keydown', {{key: parts[1], bubbles: true, cancelable: true}}));
  }} else if (kind === 'drag') {{
    var box = el.getBoundingClientRect();
    var startX = box.left + box.width / 2, midY = box.top + box.height / 2;
    var dragDx = parseFloat(parts[1]);
    var fire = function(target, type, x) {{
      target.dispatchEvent(new PointerEvent(type, {{clientX: x, clientY: midY, button: 0,
        pointerType: 'mouse', bubbles: true, cancelable: true}}));
    }};
    fire(el, 'pointerdown', startX);
    fire(window, 'pointermove', startX + dragDx / 2);
    fire(window, 'pointermove', startX + dragDx);
    fire(window, 'pointerup', startX + dragDx);
  }} else {{
    el.click();
  }}
}}
window.addEventListener('load', async function() {{
  for (var i = 0; i < CLICKS.length; i++) {{
    await meStep(CLICKS[i]);
    await meSettle(120);  // let the click's re-render (and the mock's reply) land
  }}
  if (window.frameElement) {{ await meMeasure(); }}
}});
// --mobile: tell the harness which controls stick out of the phone's width, and
// which reach down into the report button (the pane too short for its content)
async function meMeasure() {{
  await meWaitFor(function() {{ return document.querySelector('.m-header'); }});
  await meSettle(500);
  var root = document.documentElement;
  var cut = [], covered = [], shown = 0;  // shown: so an empty popup cannot pass
  var report = document.querySelector('.m-report');
  var reportTop = report ? report.getBoundingClientRect().top : Infinity;
  document.querySelectorAll('button, a, input').forEach(function(el) {{
    var box = el.getBoundingClientRect();
    if (!box.width) {{ return; }}
    shown += 1;
    if (box.left < -0.5 || box.right > window.innerWidth + 0.5) {{
      cut.push((el.className || el.tagName) + ' ends at ' + Math.round(box.right));
    }}
    if (el.closest('.pages-section') && box.bottom > reportTop + 0.5) {{
      covered.push((el.className || el.tagName) + ' ends at ' + Math.round(box.bottom) + ', report starts at ' + Math.round(reportTop));
    }}
  }});
  fetch('/measure?' + encodeURIComponent(JSON.stringify({{
    mobile: root.classList.contains('mobile'), width: window.innerWidth, scrollWidth: root.scrollWidth,
    fontSize: getComputedStyle(root).fontSize, shown: shown, cut: cut, covered: covered
  }})));
}}
(function() {{
  var DATA = {data};
  var MSG = {{}};
  try {{ var x = new XMLHttpRequest();
    x.open('GET', '../../_locales/en/messages.json', false); x.send();
    MSG = JSON.parse(x.responseText); }} catch (e) {{}}
  function port(name) {{
    var ls = [];
    meDefer(function() {{
      var d = (name && name.indexOf('devtools') >= 0) ? {{}} : DATA;
      ls.forEach(function(f) {{ f({{data: d}}); }});
    }});
    return {{name: name,
      onMessage: {{addListener: function(f) {{ ls.push(f); }}}},
      onDisconnect: {{addListener: function() {{}}}},
      postMessage: function() {{}}, disconnect: function() {{}}}};
  }}
  // Setting edits are applied to DATA and pushed back to the popup (as the
  // background does), so a key: or click step that edits a setting shows.
  var changeListeners = [];
  function applyMessage(msg) {{
    if (!msg || !DATA.settings) {{ return; }}
    if (msg.type === 'ui-bg-change-settings') {{
      Object.keys(msg.data || {{}}).forEach(function(k) {{ DATA.settings[k] = msg.data[k]; }});
    }} else if (msg.type === 'ui-bg-set-theme') {{
      DATA.settings.theme = Object.assign({{}}, DATA.settings.theme, msg.data);
    }} else {{
      return;
    }}
    meDefer(function() {{
      changeListeners.forEach(function(f) {{ f({{type: 'bg-ui-changes', data: DATA}}); }});
    }});
  }}
  var mock = {{
    runtime: {{
      connect: function(o) {{ return port(o && o.name); }},
      sendMessage: function(msg, cb) {{
        // a Chrome build asks for its data this way, a Firefox one through a port
        if (cb && msg.type === 'ui-bg-get-data') {{
          meDefer(function() {{ cb({{data: DATA}}); }});
          return;
        }}
        applyMessage(msg);
      }},
      onMessage: {{
        addListener: function(f) {{ changeListeners.push(f); }},
        removeListener: function(f) {{ changeListeners = changeListeners.filter(function(x) {{ return x !== f; }}); }}
      }},
      getURL: function(p) {{ return p; }},
      getManifest: function() {{ return {{version: '0.0.0'}}; }}
    }},
    tabs: {{create: function(o) {{ meShowCall('tabs.create ' + o.url); }}}},
    permissions: {{  // the person says yes to everything asked
      request: function(o, cb) {{ DATA.granted = o; meShowCall('permissions.request ' + JSON.stringify(o)); cb(true); }},
      getAll: function(cb) {{ cb(DATA.granted || {{}}); }}
    }},
    storage: {{local: {{get: function(o, cb) {{ cb && cb({{}}); }}}}}},
    i18n: {{
      getMessage: function(k) {{ return (MSG[k] && MSG[k].message) || ''; }},
      getUILanguage: function() {{ return 'en'; }}
    }}
  }};
  window.chrome = mock; window.browser = mock;
}})();
</script>
"""


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def write_preview(data=None, clicks=(), mobile=None):
    """Write the preview page(s) into the build; returns their paths, the one to open last."""
    with open(POPUP_HTML, encoding="utf-8") as handle:
        html = handle.read()
    inject = MOCK_SCRIPT.format(data=json.dumps(data or MOCK_DATA), clicks=json.dumps(list(clicks)))
    if mobile:
        inject = MOBILE_SCRIPT + inject
    html = html.replace('<script src="index.js" defer></script>',
                        inject + '\n        <script src="index.js" defer></script>')
    pages = {PREVIEW_NAME: html}
    if mobile:
        pages[MOBILE_NAME] = MOBILE_PAGE.format(name=PREVIEW_NAME, width=mobile)
    paths = []
    for name, content in pages.items():
        paths.append(os.path.join(BUILD, "ui", "popup", name))
        with open(paths[-1], "w", encoding="utf-8") as handle:
            handle.write(content)
    return paths


def serve(directory, port, measured):
    """Serve the build; what a --mobile page reports to /measure is appended to `measured`."""
    class Handler(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            path, _, query = self.path.partition("?")
            if path != "/measure":
                super().do_GET()
                return
            measured.append(json.loads(urllib.parse.unquote(query)))
            print(f"measured: {json.dumps(measured[-1])}", flush=True)
            self.send_response(204)
            self.end_headers()

    handler = lambda *a, **k: Handler(*a, directory=directory, **k)
    httpd = socketserver.TCPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def crop_popup(png_path, bg=(0x15, 0x15, 0x2f), pad=6):
    """Crop the full-page shot tightly to the popup (its content bounding box)."""
    try:
        from PIL import Image, ImageChops
    except ImportError:
        return None
    im = Image.open(png_path).convert("RGB")
    diff = ImageChops.difference(im, Image.new("RGB", im.size, bg)).convert("L")
    bbox = diff.point(lambda p: 255 if p > 18 else 0).getbbox()
    if bbox:
        left, top, right, bottom = bbox
        im = im.crop((max(0, left - pad), max(0, top - pad),
                      min(im.width, right + pad), min(im.height, bottom + pad)))
    out = png_path.replace(".png", "_crop.png")
    im.resize((im.width * 2, im.height * 2), Image.Resampling.LANCZOS).save(out)
    return out


def main():
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--out", default="./shots", help="output directory (default: ./shots)")
    parser.add_argument("--wait", type=float,
                        help="render wait before capture, default 4.5 (shorter waits sometimes catch text "
                             "unpainted); 10 with --mobile, whose framed page renders later")
    parser.add_argument("--scenario", choices=SCENARIOS, default="plain",
                        help="mock settings: no themes / named themes / unsaved changes")
    parser.add_argument("--click", action="append", default=[],
                        help="CSS selector (or text=…) to click after render, in order; repeatable")
    parser.add_argument("--name", default="popup_preview", help="output file stem")
    parser.add_argument("--build", help="a build dir to preview instead of this checkout's build/debug/firefox "
                                        "(e.g. a baseline worktree's, for before/after shots)")
    parser.add_argument("--active", action="store_true",
                        help="capture from an ACTIVE tab (switches your Firefox tab for a few seconds); "
                             "the default is a background tab, which doesn't steal focus")
    parser.add_argument("--serve", action="store_true",
                        help="don't capture: serve the preview and print its URL so any browser can "
                             "(the default when ~/bin/foxmcp.screenshot is missing); Ctrl-C stops it")
    parser.add_argument("--mobile", type=int, metavar="WIDTH",
                        help="render as Firefox for Android on a screen WIDTH CSS px wide (360, 412) and "
                             "fail if a control sticks out of it")
    args = parser.parse_args()

    global BUILD, POPUP_HTML
    if args.build:
        BUILD = os.path.abspath(os.path.expanduser(args.build))
        POPUP_HTML = os.path.join(BUILD, "ui", "popup", "index.html")
    if not os.path.exists(POPUP_HTML):
        raise SystemExit(f"no debug build at {POPUP_HTML} — run `npm run debug:watch` (or `npm run debug`) first")

    out = os.path.abspath(os.path.expanduser(args.out))
    os.makedirs(out, exist_ok=True)
    previews = write_preview(mock_data(args.scenario), args.click, args.mobile)
    port = free_port()
    measured = []
    httpd = serve(os.path.abspath(BUILD), port, measured)
    try:
        url = f"http://127.0.0.1:{port}/ui/popup/{os.path.basename(previews[-1])}"
        shot = os.path.join(out, f"{args.name}.png")
        shooter = os.path.expanduser("~/bin/foxmcp.screenshot")
        if args.serve or not os.path.exists(shooter):
            print(f"Preview ready: {url}", flush=True)
            print("Open it in any browser, screenshot the popup, then press Ctrl-C here "
                  "(or kill this process: both clean up).", flush=True)
            # a background job inherits "ignore SIGINT" from a non-interactive
            # shell, and SIGTERM would skip the cleanup below: catch both
            signal.signal(signal.SIGINT, lambda *_: sys.exit(0))
            signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
            while True:
                time.sleep(3600)
        time.sleep(0.3)
        result = subprocess.run(
            [shooter, url, "--out", out, "--wait", str(args.wait or (10 if args.mobile else 4.5))]
            + (["--active"] if args.active else []),
            check=True, capture_output=True, text=True,
        )
        produced = result.stdout.strip().splitlines()[-1] if result.stdout.strip() else ""
        if produced and os.path.exists(produced):
            os.replace(produced, shot)
        cropped = crop_popup(shot) if os.path.exists(shot) else None
        print(shot)
        if cropped:
            print(cropped)
        if args.mobile:
            if not measured:
                raise SystemExit("--mobile: the page reported no measurement; try a longer --wait")
            if not measured[-1]["mobile"] or not measured[-1]["shown"]:
                raise SystemExit("--mobile: the popup did not render its mobile layout")
            if measured[-1]["cut"] or measured[-1]["scrollWidth"] > measured[-1]["width"]:
                raise SystemExit(f"--mobile: wider than the {args.mobile} px screen")
            if measured[-1]["covered"]:
                raise SystemExit(f"--mobile: the report button covers {measured[-1]['covered']}")
    finally:
        httpd.shutdown()
        for preview in previews:
            if os.path.exists(preview):
                os.remove(preview)


if __name__ == "__main__":
    main()
