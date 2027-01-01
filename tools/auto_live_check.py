#!/usr/bin/env python3
"""Check what MyEyes!' Auto mode does to light and already-dark pages, in a real Firefox.

Launches a THROWAWAY headless Firefox (web-ext's temp profile, never your own) with the debug
build and loads one local test page per run; the page reports from inside the browser whether
the extension's theme sheets were ever on it and are still on it a few seconds after load.

    python3 tools/auto_live_check.py                 # every case, exit 1 on any surprise
    python3 tools/auto_live_check.py --case chips    # one case

Cases (what Auto must do, see utils/brightness-effect.ts):
  light    white page                                   -> themed
  header   white page with a dark header band           -> themed
  chips    natively dark page with pastel event chips   -> left alone. The chips sit under the
           old 16-point detector's sample points (`oldDetectorSaysLight` shows it would have
           said "light" and darkened the page a second time)
  late     white loading shell that turns dark after the DOM is ready, chips included
           -> left alone (the re-check after load sees the finished page)

Another extension's dark theme inverts the root (Stylus: `html { filter: invert(90%) hue-rotate(180deg) }`,
in a head <style>, so it is there at the first look): computed colours then say the opposite of the screen
(adr/0001, "inverted by another extension"):
  stylus      white page, `color-scheme: light` meta, pictures counter-inverted as Stylus themes do ->
              left alone: it already paints dark, and theming it would be inverted back to white
  stylusdark  natively dark page, no declaration -> themed: it paints light (the strict colour test
              would say "dark" and skip it). The theme cannot make it dark, only the filter could
  stylusdecl  the same page declaring `color-scheme: dark` -> themed: the declaration describes the
              colours under the filter, not the screen

Audit of the pages that must be left alone ("don't apply any change"): a head script logs every
DOM change of the extension (`darkreader*` nodes, `data-darkreader*` / `data-myeyes*` attributes)
with its time, and the report lists what is still on the page afterwards (`residue`, must be
empty). The log is what to read for the transient, because the theme goes on before the verdict:
  dark     natively dark page with a flat white picture (image triage would mark it)
  warm     the same, on a second origin once the extension is awake (the realistic timing)
  slow     dark page whose `load` is held back 3 s by a picture
  stream   dark single-page app: empty shell, content 3 s later inside #app, `load` 3 s after
           that. The detector cannot judge an empty body, so the theme stays until the content
           arrives (not until `load`: the check watches the whole tree)

The verdict before `load` can be wrong the other way, so there is a re-check after `load`:
  lazy     dark page with chips, 16 pictures laid out at `load`: the re-check must not take them
           (white to the probe) for a page that turned light -> left alone
  icons    dark page with chips and 32 small white icons and avatars (16 pictures, 16 background
           images, about 6% of a cell each) from the start -> left alone: an icon weighs the share of
           its cell it covers, not a whole white cell (adr/0001). Either kind alone at whole cells
           would theme the page, so each of the probe's two branches is checked
  flip     dark when the extension looks, light 2 s later, `load` held back 3 s -> themed again
           at the end. The report prints how long the page was bright (the cost of not waiting
           for `load` before the first verdict)
  spaflip  a single-page app whose dark view (a class on <html>, as anki-tab's Settings view on ankiweb.net)
           is judged dark, and which 2.5 s after `load` (well after the re-check above) navigates
           in the same document (history.pushState) to a light view -> themed again at the end,
           with no new document and so no new verdict. The report prints how long the page was bright
  spaslow  the same, `load` held back 3 s by a picture: judged dark before `load`, so the re-check 1 s after
           `load` hands over to the watch
  spalate  the same, for a page judged dark only by the re-check 1 s after `load` (white at the first
           look, its dark view 0.7 s after `load`) -> themed again at the end
  darkpoke a dark page whose content changes every 50 ms and whose root class changes once -> left
           alone, and there are at most two looks in all (the verdict's and the one for the class):
           content alone must not set the watch looking, nor may its own look

What a page declares, and how its styles change, must not fool the look without the theme:
  declared   declares dark in every way (meta, property, `dark` class, data-theme), paints white -> themed
  schemedark dark by `color-scheme` alone, no colours of its own  -> left alone
  motion     white page with a reduced-motion reset (.01 ms transitions on everything) and a CSP that
             allows only its own stylesheet                        -> themed
  motiondark the same reset on a dark page                         -> left alone
  fade       white page with 2 s colour transitions                -> themed, and once dark never light
             again (the detector's looks without the theme leave no fade behind)

A site visited again (adr/0007), run with the page seeing `prefers-color-scheme: dark` (as on Carlos's Mac,
so fallback.js flattens pages); the report is the second visit's, in what looks like a new tab (sessionStorage
cleared, the origin's localStorage kept):
  revisit        natively dark -> not touched at all: neither the theme that goes on before the verdict
                 nor the flat fallback colour may appear (the report prints when they did)
  revisitlight   white page -> themed, as the first time
  revisitstream  the page of every day: a single-page app, dark from its first byte, empty shell for 3 s, then
                 content -> not touched at all, even while the detector cannot yet judge the empty shell
  revisitshellturned  the same app after a redesign, its empty shell white the second time -> must end themed;
                 the report says how long nothing covered the white shell (the hold's peek interval)
  revisitturned  dark the first time, white from its first byte the second -> must end themed. The report
                 says how long nothing covered the white page, which is the price of remembering "dark"
  revisitdeclared  as revisitturned, the second page also declaring dark -> must end themed

Needs: a Firefox debug build (`node tasks/cli.js build --debug --firefox-mv2`, i.e.
build/debug/firefox), the devDependency web-ext (`npm install`) and Firefox itself. Python
standard library only. Nothing bright is shown anywhere: it is headless.

In Chromium (`--chromium --allowed`, the chrome-mv3 build: `node tasks/cli.js build --debug --chrome-mv3`):
the same pages, in a throwaway headless Chromium 138 that tools/chromium_launch.py starts with flags only
(no DevTools protocol, no window, a throwaway profile). The global browser rule bans headless Chrome, so
it runs only after Carlos allowed it (`--allowed`; he did on 2026-12-19, for the MyEyes! Chrome task). Every
case asks for `prefers-color-scheme: dark`, as his dark-mode Mac gives Firefox (flags and a seeded profile;
the page reports what it saw). A dark-scheme case (`revisit*`) whose page saw light is NOT JUDGED, never ok; nor are `slow` and `lazy` at
another viewport than Firefox's 1366x683. One more case:
  wake       white page visited twice, 50 s apart: Chrome stops an idle extension service worker after
             30 s, so the second visit must find the extension working again -> themed both times
Run it with `--build-dir build/release/chrome-mv3` to check what would ship. Python standard library only.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import struct
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import chromium_launch
from live_check_teardown import NO_RELEASE_PREF, RELEASE_FOUND, teardown

REPO = Path(__file__).resolve().parent.parent
FIREFOX_MAC = "/Applications/Firefox.app/Contents/MacOS/firefox"

# the page reports this long after `load`: the re-check runs 1 s after load, plus slack
SETTLE_MS = 5000
# how long the "slow" case's picture takes: `load` (and the verdict) cannot come sooner
SLOW_IMAGE_S = 3
# the "wake" case (Chromium only): how long the page stays silent between its two visits. Chrome stops an
# extension's service worker after 30 s without events; the extension's own alarm wakes it once a minute
WAKE_IDLE_MS = 50000

SCRIPT = """
const themeSheets = () => [...document.querySelectorAll('style')].filter((s) => s.classList.contains('darkreader')).length;
const t0 = performance.now();
let seenThemed = false;

// the old detector's sampling (inject/detector.ts hasBuiltInDarkTheme before this change): the
// first light sampled point says "light". Only meaningful once the theme's sheets are gone.
const sampleGrid = () => {
    const w = innerWidth, h = innerHeight;
    const sx = Math.floor(w / Math.min(4, Math.ceil(w / 256)));
    const sy = Math.floor(h / Math.min(4, Math.ceil(h / 256)));
    const pts = [];
    for (let y = Math.floor(sy / 2); y < h; y += sy) for (let x = Math.floor(sx / 2); x < w; x += sx) pts.push([x, y]);
    return pts;
};
const rgba = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return {r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1}; };
const lightness = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
const oldDetectorSaysLight = () => {
    const seen = new Set();
    for (const [x, y] of sampleGrid()) {
        const el = document.elementFromPoint(x, y);
        if (!el || seen.has(el) || el.tagName === 'IMG') continue;
        seen.add(el);
        const s = getComputedStyle(el);
        const bg = rgba(s.backgroundColor);
        if (bg.a === 1) { if (lightness(bg) > 0.6) return true; }
        else if (lightness(rgba(s.color)) < 0.4) return true;
    }
    return false;
};

// pastel event chips centred on the old detector's sample points
const addChips = () => {
    for (const [x, y] of sampleGrid().slice(0, 6)) {
        const chip = document.createElement('div');
        chip.className = 'chip';
        chip.style.cssText = `left:${x - 45}px;top:${y - 14}px`;
        chip.textContent = 'Event';
        document.body.appendChild(chip);
    }
};

const poll = setInterval(() => { if (themeSheets()) seenThemed = true; }, 100);
addEventListener('load', () => setTimeout(() => {
    clearInterval(poll);
    // "warm": the first origin only wakes the extension up; the report comes from the second one
    if (typeof WARM_UP !== 'undefined' && location.hostname === '127.0.0.1') {
        location.replace(location.href.replace('127.0.0.1', 'localhost'));
        return;
    }
    // "revisit": the report comes from the second visit to the same origin, in what looks like a new
    // tab (no sessionStorage; localStorage, the page origin's, stays: that is all a visit leaves)
    if (typeof REVISIT !== 'undefined' && !location.search) {
        try { sessionStorage.clear(); } catch (e) {}
        location.replace('/?visit=2');
        return;
    }
    // "wake" (Chromium): report the first visit as a phase, stay quiet long enough for Chrome to stop
    // the idle service worker (30 s), then visit again: the report comes from the second visit
    if (typeof WAKE !== 'undefined' && !location.search) {
        fetch('/phase', {method: 'POST', body: JSON.stringify({first: {themed: themeSheets() > 0, seenThemed}})})
            .then(() => setTimeout(() => location.replace('/?visit=2'), %(wake_idle)d));
        return;
    }
    const finalThemed = themeSheets() > 0;
    fetch('/report', {method: 'POST', body: JSON.stringify({
        case: CASE, seenThemed, finalThemed,
        prefersDark: matchMedia('(prefers-color-scheme: dark)').matches,
        oldDetectorSaysLight: finalThemed ? null : oldDetectorSaysLight(),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        wasEnabledForHost: (() => { try { return sessionStorage.getItem('__darkreader__wasEnabledForHost'); } catch (e) { return null; } })(),
        changes, residue: residue(), flipAt: window.flipAt ?? null,
        // a debug build marks every page it runs on (inject/index.ts)
        debugBuild: document.documentElement.getAttribute('data-myeyes-debug') === '1',
        everDark: window.everDark ?? null, lightAgain: window.lightAgain ?? false,
        viewport: [innerWidth, innerHeight],
    })});
}, %(settle)d));
"""

# Runs first in <head>: logs every DOM change from then on, so a page that is left alone can be
# audited for what MyEyes! touched on the way (the theme goes on first and comes off when the
# detector says "dark"). A change is the extension's when its name says so: the theme's
# `darkreader` nodes and `data-darkreader*` attributes, `data-myeyes*` attributes, any inline
# `style` change on the root. The page's own changes (chips, body class) are not counted.
HEAD_SCRIPT = """
const changes = [];
const T0 = performance.now();
const ownName = (n) => n.nodeType === 1 ? n.tagName.toLowerCase() + (typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\\s+/).join('.') : '') : n.nodeName;
// (the debug build's own marker on the root, src/inject/index.ts, is not a trace of the theme)
const isOurs = (text) => /darkreader|myeyes/i.test(text) && !/data-myeyes-debug/.test(text);
const record = (what, text, extra) => { if (isOurs(text) || extra) changes.push({t: Math.round(performance.now() - T0), what, text}); };
new MutationObserver((records) => {
    for (const r of records) {
        if (r.type === 'attributes') {
            const root = r.target === document.documentElement;
            record('attr', `${ownName(r.target)}[${r.attributeName}]`, r.attributeName === 'style' && root);
        } else {
            r.addedNodes.forEach((n) => record('add', ownName(n)));
            r.removedNodes.forEach((n) => record('remove', ownName(n)));
        }
    }
}).observe(document, {subtree: true, childList: true, attributes: true});
// the flat fallback colour (fallback.js) is put there at document_start, before this script runs: count
// what is already on the page as added now
document.querySelectorAll('[class*=darkreader]').forEach((n) => record('add', ownName(n)));
// what is on the page now that the extension put there (called when the page reports)
const residue = () => {
    const out = [];
    const rootAttrs = [...document.documentElement.attributes].map((a) => a.name).filter((n) => isOurs(n) || n === 'style');
    if (rootAttrs.length) out.push('html attrs: ' + rootAttrs.join(','));
    document.querySelectorAll('[class*=darkreader],[class*=myeyes],[id*=darkreader],[id*=myeyes],[data-myeyes-image],[data-myeyes-reveal],meta[name=darkreader]').forEach((n) => out.push(ownName(n)));
    document.querySelectorAll('[data-myeyes-image],[data-myeyes-reveal]').forEach((n) => out.push(ownName(n) + ' marked'));
    if (document.adoptedStyleSheets && document.adoptedStyleSheets.length) out.push('adoptedStyleSheets: ' + document.adoptedStyleSheets.length);
    return out;
};
"""

BASE_CSS = """
body{margin:0;padding:24px;font:16px sans-serif;min-height:100vh}
.chip{position:absolute;width:90px;height:28px;border-radius:6px;background:#a8c7fa;color:#041e49;
      font:13px/28px sans-serif;text-align:center}
.cols{display:grid;grid-template-columns:repeat(7,1fr);gap:0;height:70vh;margin-top:24px}
.cols div{border-left:1px solid #444;padding:6px}
"""

PAGES = {
    "light": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>light</title>
<style>%(css)s body{background:#fff;color:#222}</style>
<body><h1>Plain white page</h1><p>Lots of white.</p><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'light'; %(script)s</script>""",
    "header": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>header</title>
<style>%(css)s body{background:#fafafa;color:#222;padding:0}
header{background:#131314;color:#e3e3e3;padding:16px 24px}main{padding:24px}</style>
<body><header>Dark header band</header><main><p>The rest of the page is white.</p><div class=cols><div>A</div><div>B</div><div>C</div><div>D</div><div>E</div><div>F</div><div>G</div></div></main>
<script>const CASE = 'header'; %(script)s</script>""",
    "chips": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>chips</title>
<style>%(css)s body{background:#131314;color:#e3e3e3}</style>
<body><h1>Natively dark, calendar-like</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'chips'; %(script)s addChips();</script>""",
    "dark": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>dark</title>
<style>%(css)s body{background:#131314;color:#e3e3e3} img{display:block;margin:24px 0}</style>
<body><h1>Natively dark, with a bright picture</h1><img src="/white.png" width=240 height=160 alt="">
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'dark'; %(script)s</script>""",
    "warm": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>warm</title>
<style>%(css)s body{background:#131314;color:#e3e3e3}</style>
<body><h1>Natively dark, second origin in a warm browser</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'warm'; const WARM_UP = true; %(script)s addChips();</script>""",
    # a site visited every day (adr/0007): the same page, a second time in what looks like a new tab. The
    # report is the second visit's; the first one has left whatever a visit leaves in the page's origin
    "revisit": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>revisit</title>
<style>%(css)s body{background:#131314;color:#e3e3e3}</style>
<body><h1>Natively dark, visited again</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'revisit'; const REVISIT = true; %(script)s addChips();</script>""",
    # a light site visited again: the remembered verdict is "light", nothing changes (themed, as the first time)
    "revisitlight": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>revisitlight</title>
<style>%(css)s body{background:#fff;color:#222}</style>
<body><h1>Plain white page, visited again</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'revisitlight'; const REVISIT = true; %(script)s</script>""",
    # the risk of remembering "dark": the site turned light between the visits (a redesign, a theme
    # switch). The first visit is dark, the second is white from its first byte. It must end themed;
    # the report says how long nothing of the extension covered it
    "revisitturned": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>revisitturned</title>
<style>%(css)s body{background:#131314;color:#e3e3e3} html.turned body{background:#fff;color:#222}</style>
<script>if (location.search) document.documentElement.classList.add('turned');</script>
<body><h1>Dark the first time, white the second</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'revisitturned'; const REVISIT = true; %(script)s if (!location.search) addChips();</script>""",
    # #app stays open across the split: the content arrives inside it, as a single-page app builds
    # its page (a change deep in the body, not a new child of the root)
    "stream": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>stream</title>
<style>%(css)s body{background:#131314;color:#e3e3e3;min-height:0;padding:0} img{display:block;margin:24px 0}</style>
<body><div id=app>
<!--SPLIT--><h1>Natively dark single-page app: empty shell first, content later, `load` last</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<img src="/slow.png" width=240 height=160 alt="">
<script>const CASE = 'stream'; %(script)s addChips();</script></div>""",
    # the page a person opens every day (Calendar, Gmail): a single-page app, dark from its first byte, whose
    # shell is empty until its script has built the page. The detector cannot judge an empty body, so what
    # a remembered verdict does until the content exists is what is seen here
    "revisitstream": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>revisitstream</title>
<style>%(css)s body{background:#131314;color:#e3e3e3;min-height:0;padding:0} img{display:block;margin:24px 0}</style>
<body><div id=app>
<!--SPLIT--><h1>Natively dark single-page app, visited again: empty shell first, content later</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<img src="/slow.png" width=240 height=160 alt="">
<script>const CASE = 'revisitstream'; const REVISIT = true; %(script)s addChips();</script></div>""",
    # the same app after a redesign: the first visit is dark, the second shell is white and empty for 3 s. A
    # page nothing can judge yet and whose own colours say "light": it must end themed, and the report says
    # how long nothing covered the white shell
    "revisitshellturned": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>revisitshellturned</title>
<style>%(css)s body{background:#131314;color:#e3e3e3;min-height:0;padding:0} html.turned body{background:#fff;color:#222} img{display:block;margin:24px 0}</style>
<script>if (location.search) document.documentElement.classList.add('turned');</script>
<body><div id=app>
<!--SPLIT--><h1>Dark the first time, a white empty shell the second</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<img src="/slow.png" width=240 height=160 alt="">
<script>const CASE = 'revisitshellturned'; const REVISIT = true; %(script)s if (!location.search) addChips();</script></div>""",
    # a dark page with calendar-like chips (the strict test says "light", so the probe decides) whose
    # pictures (avatars, thumbnails) are laid out at `load`, after the early dark verdict: the probe
    # counts every picture cell as white, so a re-check that trusted it would put the theme back on a
    # page that is dark. 16 cells of 160 = +0.1 on a mean the threshold puts at 0.08
    "lazy": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>lazy</title>
<style>%(css)s body{background:#131314;color:#e3e3e3} .pic{position:absolute;width:20px;height:20px}</style>
<body><h1>Natively dark, calendar-like, pictures arrive at `load`</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<img src="/slow.png" width=240 height=160 alt="" style="position:absolute;left:0;bottom:0">
<script>const CASE = 'lazy'; %(script)s addChips();
addEventListener('load', () => {
    for (let i = 0; i < 16; i++) {
        const pic = document.createElement('img');
        pic.className = 'pic';
        pic.src = '/white.png';
        // the centre of the probe's cell (4 columns of its 16 x 10 grid, in 4 different rows)
        pic.style.left = Math.floor(((i %% 4) * 4 + 1.5) * innerWidth / 16 - 10) + 'px';
        pic.style.top = Math.floor((Math.floor(i / 4) * 2 + 0.5) * innerHeight / 10 - 10) + 'px';
        document.body.appendChild(pic);
    }
});</script>""",
    # a dark page with calendar-like chips and, from the start (not at `load`, where the re-check
    # counts pictures as black), 32 small white icons and avatars, each on the centre of a cell of
    # the probe's grid: 16 pictures (the `media` branch of the probe) and 16 `background-image`
    # boxes (the other branch), each 20 x 20 px, about 6% of a cell. Counted as whole white cells,
    # either kind alone is +0.1 on a threshold of 0.08 and darkens the dark page a second time, so
    # "left alone" shows that each branch weighs the share it covers (together +0.012)
    "icons": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>icons</title>
<style>%(css)s body{background:#131314;color:#e3e3e3}
.pic{position:absolute;width:20px;height:20px} .ico{position:absolute;width:20px;height:20px;background:url(/white.png) center/contain no-repeat}</style>
<body><h1>Natively dark, calendar-like, small icons and avatars from the start</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'icons'; %(script)s addChips();
for (let i = 0; i < 32; i++) {
    const picture = i < 16;
    const el = document.createElement(picture ? 'img' : 'div');
    el.className = picture ? 'pic' : 'ico';
    if (picture) el.src = '/white.png';
    // the centre of a probe cell: 8 of the 16 columns and 4 of the 10 rows, 32 different cells
    el.style.left = Math.floor(((i %% 8) * 2 + 1.5) * innerWidth / 16 - 10) + 'px';
    el.style.top = Math.floor((Math.floor(i / 8) * 2 + 0.5) * innerHeight / 10 - 10) + 'px';
    document.body.appendChild(el);
}</script>""",
    # dark when the extension looks, light 2 s later, `load` (held back by the picture) after that:
    # the early dark verdict is wrong and only the re-check after `load` can bring the theme back
    "flip": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>flip</title>
<style>%(css)s body{background:#131314;color:#e3e3e3} body.light{background:#fff;color:#222}</style>
<body><h1>Dark splash, then a light app, `load` held back by a picture</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<img src="/slow.png" width=240 height=160 alt="">
<script>const CASE = 'flip'; %(script)s
setTimeout(() => { window.flipAt = Math.round(performance.now() - T0); document.body.classList.add('light'); }, 2000);</script>""",
    "spaflip": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>spaflip</title>
<style>%(css)s body{background:#fff;color:#222}
html.dark-view{background:#111 !important;color-scheme:dark} html.dark-view body{background:#111 !important;color:#ccc !important}</style>
<script>document.documentElement.classList.add('dark-view')</script>
<body><h1>A single-page app: dark view, then (same document) a light one</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'spaflip'; %(script)s
addEventListener('load', () => setTimeout(() => {
    window.flipAt = Math.round(performance.now() - T0);
    history.pushState({}, '', '/decks');
    document.documentElement.classList.remove('dark-view');
}, 2500));</script>""",
    "spalate": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>spalate</title>
<style>%(css)s body{background:#fff;color:#222}
html.dark-view{background:#111 !important;color-scheme:dark} html.dark-view body{background:#111 !important;color:#ccc !important}</style>
<body><h1>White, a dark view 0.7 s after `load` (judged dark by the re-check), then a light one</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'spalate'; %(script)s
addEventListener('load', () => {
    setTimeout(() => document.documentElement.classList.add('dark-view'), 700);
    setTimeout(() => {
        window.flipAt = Math.round(performance.now() - T0);
        history.pushState({}, '', '/decks');
        document.documentElement.classList.remove('dark-view');
    }, 2500);
});</script>""",
    "spaslow": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>spaslow</title>
<style>%(css)s body{background:#fff;color:#222}
html.dark-view{background:#111 !important;color-scheme:dark} html.dark-view body{background:#111 !important;color:#ccc !important}</style>
<script>document.documentElement.classList.add('dark-view')</script>
<body><h1>A single-page app, dark view, `load` held back by a picture, then (same document) a light view</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<img src="/slow.png" width=240 height=160 alt="">
<script>const CASE = 'spaslow'; %(script)s
addEventListener('load', () => setTimeout(() => {
    window.flipAt = Math.round(performance.now() - T0);
    history.pushState({}, '', '/decks');
    document.documentElement.classList.remove('dark-view');
}, 2500));</script>""",
    "darkpoke": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>darkpoke</title>
<style>%(css)s body{background:#fff;color:#222}
html.dark-view{background:#111 !important;color-scheme:dark} html.dark-view body{background:#111 !important;color:#ccc !important}</style>
<script>document.documentElement.classList.add('dark-view')</script>
<body><h1>A dark page whose content changes all the time and whose root class changes once</h1><div id=ticker></div>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'darkpoke'; %(script)s
setInterval(() => { const t = document.getElementById('ticker'); t.textContent = ''; t.append(document.createElement('span')); }, 50);
addEventListener('load', () => setTimeout(() => document.documentElement.classList.add('poked'), 2500));</script>""",
    "slow": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>slow</title>
<style>%(css)s body{background:#131314;color:#e3e3e3}</style>
<body><h1>Natively dark, still loading a big picture</h1><img src="/slow.png" width=240 height=160 alt="">
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'slow'; %(script)s addChips();</script>""",
    # a Stylus-style dark theme on a light page: the root is inverted (the canvas too), pictures are
    # inverted back. The page paints dark, so Auto must not darken it a second time
    "stylus": """<!doctype html><meta charset=utf-8><meta name=color-scheme content=light><script>%(head)s</script><title>stylus</title>
<style>%(css)s html{filter:invert(90%%) hue-rotate(180deg)} body{background:#fff;color:#222}
img{display:block;margin:24px 0;filter:invert(1) hue-rotate(180deg)}</style>
<body><h1>Light page under an inverting dark theme</h1><img src="/white.png" width=240 height=160 alt="">
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'stylus'; %(script)s</script>""",
    # a natively dark page under the same theme: it paints light. No declaration, so the strict colour
    # test (computed colours are dark) would have said "already dark"
    "stylusdark": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>stylusdark</title>
<style>%(css)s html{filter:invert(90%%) hue-rotate(180deg)} body{background:#131314;color:#e3e3e3}</style>
<body><h1>Dark page under an inverting dark theme</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'stylusdark'; %(script)s</script>""",
    "stylusdecl": """<!doctype html><meta charset=utf-8><meta name=color-scheme content=dark><script>%(head)s</script><title>stylusdecl</title>
<style>%(css)s html{filter:invert(90%%) hue-rotate(180deg)} body{background:#131314;color:#e3e3e3}</style>
<body><h1>Dark page declaring color-scheme: dark, under an inverting dark theme</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'stylusdecl'; %(script)s</script>""",
    "late": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>late</title>
<style>%(css)s body{background:#fff;color:#222} body.dark{background:#131314;color:#e3e3e3}</style>
<body><h1>Loading shell, then dark</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'late'; %(script)s
addEventListener('DOMContentLoaded', () => setTimeout(() => { document.body.classList.add('dark'); addChips(); }, 400));</script>""",
    # a page that says it is dark in every way there is, and paints white (seen on a next-themes site whose
    # "dark" variables are white)
    "declared": """<!doctype html><html class=dark data-theme=dark style="color-scheme: dark"><meta charset=utf-8>
<meta name=color-scheme content=dark><script>%(head)s</script><title>declared</title>
<style>%(css)s body{background:#fff;color:#222}</style>
<body class=dark><h1>Declared dark, painted white</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'declared'; %(script)s</script>""",
    # the same site again, after a visit that ended in "dark" (what 0.1.5 remembered for it): the hold
    # before the theme (adr/0007) must not believe the declaration either
    "revisitdeclared": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>revisitdeclared</title>
<style>%(css)s body{background:#131314;color:#e3e3e3} html.dark body{background:#fff;color:#222}</style>
<script>if (location.search) { document.documentElement.classList.add('dark'); document.documentElement.style.colorScheme = 'dark'; }</script>
<body><h1>Dark the first time, then white and declared dark</h1>
<div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'revisitdeclared'; const REVISIT = true; %(script)s if (!location.search) addChips();</script>""",
    # dark by its `color-scheme` alone: no colour of its own, the browser paints the canvas and the text
    "schemedark": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>schemedark</title>
<style>%(css)s :root{color-scheme:dark}</style>
<body><h1>Dark by color-scheme alone</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'schemedark'; %(script)s</script>""",
    # the usual reduced-motion reset (here whatever the system says): every property, on every element,
    # changes through a .01 ms transition, so a style read right after a change is still the old one. The
    # page's CSP allows its own stylesheet only: the detector's transition blocker must get through it
    "motion": """<!doctype html><meta charset=utf-8><meta http-equiv=content-security-policy content="style-src 'nonce-page'"><script>%(head)s</script><title>motion</title>
<style nonce=page>%(css)s body{background:#fff;color:#222}
*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}</style>
<body><h1>White page with a reduced-motion reset</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'motion'; %(script)s</script>""",
    # the same reset on a dark page: the blocker must not turn a dark page into a "light" one
    "motiondark": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>motiondark</title>
<style>%(css)s body{background:#131314;color:#e3e3e3}
*,*::before,*::after{transition-duration:.01ms!important}</style>
<body><h1>Dark page with a reduced-motion reset</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'motiondark'; %(script)s addChips();</script>""",
    # slow colour transitions of the page's own. The looks without the theme (one after `load` too, the
    # verdict's re-check) must leave no trace: once the page has been dark it never fades back to light
    "fade": """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>fade</title>
<style>%(css)s body{background:#fff;color:#222} body,div,h1{transition:background-color 2s,color 2s}</style>
<body><h1>White page with slow colour transitions</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'fade'; %(script)s
let wasDark = false;
setInterval(() => {
    const dark = lightness(rgba(getComputedStyle(document.body).backgroundColor)) < 0.3;
    if (wasDark && !dark) window.lightAgain = true;
    wasDark ||= dark;
    window.everDark = wasDark;
}, 30);</script>""",
}

PAGES["wake"] = """<!doctype html><meta charset=utf-8><script>%(head)s</script><title>wake</title>
<style>%(css)s body{background:#fff;color:#222}</style>
<body><h1>White page, visited twice with the service worker idle between</h1><div class=cols><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div><div>Sun</div></div>
<script>const CASE = 'wake'; const WAKE = true; %(script)s</script>"""

# cases that only make sense in Chromium (a service worker that can be stopped): not in a Firefox run
CHROMIUM_ONLY = {"wake"}

EXPECT_THEMED = {"wake": True, "light": True, "header": True, "chips": False, "dark": False, "warm": False, "slow": False, "stream": False, "late": False, "lazy": False, "icons": False, "flip": True, "spaflip": True, "spalate": True, "spaslow": True, "darkpoke": False,
                 "stylus": False, "stylusdark": True, "stylusdecl": True,
                 "revisit": False, "revisitlight": True, "revisitturned": True, "revisitstream": False,
                 "revisitshellturned": True, "revisitdeclared": True,
                 "declared": True, "schemedark": False, "motion": True, "motiondark": False, "fade": True}

# What a revisit is for (adr/0007): a page remembered as dark and still dark is not touched at all, not
# even by the theme that goes on before the verdict nor by the flat fallback colour of fallback.js
REVISIT_UNTOUCHED = {"revisit", "revisitstream"}
# The fallback and the revisit cases need a page that sees `prefers-color-scheme: dark`, as on Carlos's Mac
# (tools/firefox_policy.py sets the same pref): without it fallback.js never runs
DARK_SCHEME_CASES = {"revisit", "revisitlight", "revisitturned", "revisitstream", "revisitshellturned", "revisitdeclared"}
DARK_SCHEME_PREF = "--pref=layout.css.prefers-color-scheme.content-override=0"
# at the detector's threshold: they only mean something at chromium_launch.VIEWPORT (544 high flipped both)
VIEWPORT_CASES = {"slow", "lazy"}

THEME_NODE = "style.darkreader.darkreader--user-agent"
# the style element every look without the theme puts on the root for a moment (inject/detector.ts withoutTheme)
STILL_NODE = "style.darkreader.darkreader--still"
# the cases about the dark watch (a page judged dark is looked at again): they print how many looks there were
WATCH_CASES = {"spaflip", "spalate", "spaslow", "darkpoke"}
FALLBACK_NODE = "style.darkreader.darkreader--fallback"


def page_for(case: str) -> str:
    script = SCRIPT % {"settle": SETTLE_MS, "wake_idle": WAKE_IDLE_MS}
    return PAGES[case] % {"css": BASE_CSS, "script": script, "head": HEAD_SCRIPT}


def white_png(size: int = 64) -> bytes:
    """A flat white square: what image triage would invert if it were running."""
    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))
    rows = b"".join(b"\x00" + b"\xff\xff\xff" * size for _ in range(size))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def serve(page: str) -> tuple[ThreadingHTTPServer, dict, threading.Event]:
    """Serve `page` on a free loopback port. Whatever the page POSTs to /report ends up in the returned
    dict and sets the event; a POST to /phase only adds to the dict (a report in two steps)."""
    report: dict = {}
    got = threading.Event()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            del format, args  # silence the per-request log

        def do_GET(self):
            if "<!--SPLIT-->" in page and self.path.split("?")[0] == "/":  # (a revisit asks for /?visit=2)
                # HTTP/1.0, no Content-Length: the browser renders what it has and waits for the rest
                first, rest = page.split("<!--SPLIT-->")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(first.encode())
                self.wfile.flush()
                time.sleep(SLOW_IMAGE_S)
                self.wfile.write(rest.encode())
                return
            if self.path.startswith("/slow.png"):
                time.sleep(SLOW_IMAGE_S)  # holds back `load`, as a big picture on a real page does
            is_image = self.path.startswith(("/white.png", "/slow.png"))
            body = white_png() if is_image else page.encode()
            self.send_response(200)
            self.send_header("Content-Type", "image/png" if is_image else "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            report.update(json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0)))))
            self.send_response(200)
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"ok")
            if not self.path.startswith("/phase"):
                got.set()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, report, got


def run_case(case: str, build_dir: Path, firefox: str | None, timeout: int, chromium: bool = False) -> dict | None:
    server, report, got = serve(page_for(case))
    url = f"http://127.0.0.1:{server.server_address[1]}/"

    if chromium:
        return run_chromium(case, build_dir, url, server, got, report, timeout)

    cmd = [str(REPO / "node_modules/.bin/web-ext"), "run", "--source-dir", str(build_dir), "--start-url", url,
           "--arg=--headless", "--no-reload", "--no-input", "--no-config-discovery", NO_RELEASE_PREF]
    if firefox:
        cmd += ["--firefox", firefox]
    if case in DARK_SCHEME_CASES:
        cmd.append(DARK_SCHEME_PREF)
    log_path = Path(tempfile.mkdtemp(prefix="auto-live-check-")) / "web-ext.log"
    with open(log_path, "w") as log:
        # its own process group, so one signal takes down web-ext and the Firefox it started
        proc = subprocess.Popen(cmd, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
                                env={**os.environ, "PATH": "/opt/homebrew/bin:" + os.environ.get("PATH", "")})
        try:
            ok = got.wait(timeout)
        finally:
            released = teardown(proc, server.server_address[1])  # web-ext, any Firefox that escaped it, its profile
            server.shutdown()
    if released:
        print(f"[{case}] {RELEASE_FOUND}", file=sys.stderr)
        return None
    if not ok:
        print(f"[{case}] no report within {timeout} s: see {log_path}", file=sys.stderr)
        return None
    return report


def run_chromium(case: str, build_dir: Path, url: str, server: ThreadingHTTPServer, got: threading.Event,
                 report: dict, timeout: int) -> dict | None:
    """One case in a throwaway headless Chromium (tools/chromium_launch.py, the waiver Carlos gave for
    this task): the unpacked build, no DevTools protocol, no window. The page asks for `prefers-color-scheme:
    dark` in every case, as every case sees on his dark-mode Mac in Firefox. The report comes from the page;
    what the browser logged (extension errors included) is kept in `log` and its extension lines shown."""
    profile = chromium_launch.new_profile()
    chromium_launch.seed_dark_scheme(profile)
    log = Path(tempfile.mkdtemp(prefix="chromium-live-check-")) / f"{case}.log"
    proc = None
    try:
        proc = chromium_launch.launch(chromium_launch.build_args(profile, build_dir, url, log, True))
        ok = got.wait(timeout + (WAKE_IDLE_MS // 1000 if case == "wake" else 0))
    finally:
        chromium_launch.teardown(profile, proc)
        server.shutdown()
    shown = extension_log_lines(log)
    if shown:
        print(f"[{case}]   browser log, extension lines ({len(shown)} of the log in {log}):")
        for line in shown[:12]:
            print(f"[{case}]     {line}")
    if not ok:
        print(f"[{case}] no report within {timeout} s: see {log}", file=sys.stderr)
        return None
    return report


def extension_log_lines(log: Path) -> list[str]:
    """The lines of Chromium's log that come from an extension or that say an extension failed to load."""
    try:
        text = log.read_text(errors="replace")
    except OSError:
        return []
    keep = ("chrome-extension://", "Extension error", "Could not load extension", "Unrecognized manifest key",
            "Service worker registration failed", "Manifest")
    return [line.strip()[:240] for line in text.splitlines() if any(k in line for k in keep)]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--case", choices=sorted(PAGES), action="append", help="case to run (repeatable; default: all)")
    ap.add_argument("--build-dir", type=Path, default=None, help="unpacked build (default: build/debug/firefox, or build/debug/chrome-mv3 with --chromium)")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None, help="Firefox binary (default: web-ext's own lookup)")
    ap.add_argument("--chromium", action="store_true", help="run in a throwaway headless Chromium (/Applications/Chromium.app, no window, no DevTools protocol) instead of headless Firefox; needs a chrome-mv3 build and --allowed")
    ap.add_argument("--allowed", action="store_true", help="Carlos said a headless Chromium may run this time (the global browser rule bans it; see tools/chromium_launch.py)")
    ap.add_argument("--timeout", type=int, default=90, help="seconds to wait for each report")
    args = ap.parse_args()

    if args.chromium and not args.allowed:
        print("not run: a headless Chromium needs Carlos's OK each time (global browser rule); pass --allowed once he gave it", file=sys.stderr)
        return 2

    if args.build_dir is None:
        args.build_dir = REPO / ("build/debug/chrome-mv3" if args.chromium else "build/debug/firefox")
    if not (args.build_dir / "manifest.json").exists() or not (args.chromium or (REPO / "node_modules/.bin/web-ext").exists()):
        print(f"need a debug build in {args.build_dir} and web-ext: npm install && node tasks/cli.js build --debug --firefox-mv2 (or --chrome-mv3 with --chromium)", file=sys.stderr)
        return 2
    cases = args.case or [c for c in PAGES if args.chromium or c not in CHROMIUM_ONLY]
    if not args.chromium and CHROMIUM_ONLY.intersection(cases):
        print(f"{sorted(CHROMIUM_ONLY.intersection(cases))} only run with --chromium", file=sys.stderr)
        return 2
    if args.chromium and not chromium_launch.APP.exists():
        print(f"no Chromium at {chromium_launch.APP}", file=sys.stderr)
        return 2

    failures = 0
    unjudged = 0
    # only a debug build marks its pages, so a release build under --build-dir is not held to it
    marks = not args.chromium and "data-myeyes-debug" in (args.build_dir / "inject/index.js").read_text()
    for case in cases:
        report = run_case(case, args.build_dir, args.firefox, args.timeout, chromium=args.chromium)
        if report is None:
            failures += 1
            continue
        if args.chromium and not report.get("prefersDark"):
            # dark was asked (flags and a seeded profile) and the page still saw light. A case that is about
            # a dark-scheme page (fallback.js never runs without it) says nothing then: not judged, not ok
            print(f"[{case}] {'NOT JUDGED' if case in DARK_SCHEME_CASES else 'note'}: the page saw prefers-color-scheme light although dark was asked")
            if case in DARK_SCHEME_CASES:
                unjudged += 1
                continue
        if args.chromium and report.get("viewport") != list(chromium_launch.VIEWPORT):
            print(f"[{case}] {'NOT JUDGED' if case in VIEWPORT_CASES else 'note'}: the page saw a {report.get('viewport')} viewport, not {list(chromium_launch.VIEWPORT)}: HEADLESS_UI_HEIGHT in tools/chromium_launch.py is off")
            # a run needs Carlos's yes, so keep what the page said even when it is not judged
            print(f"[{case}]   report: {json.dumps({k: v for k, v in report.items() if k != 'changes'})}")
            if case in VIEWPORT_CASES:
                unjudged += 1
                continue
        want = EXPECT_THEMED[case]
        # a page left alone must carry no trace of the extension once the verdict is in
        leftover = [] if want else report.get("residue", [])
        changes = report.pop("changes", [])
        starts = [c["t"] for c in changes if c["what"] == "add" and c["text"] == THEME_NODE]
        ends = [c["t"] for c in changes if c["what"] == "remove" and c["text"] == THEME_NODE]
        flip_at = report.get("flipAt")
        # flip: the theme must come off before the page turns light (an early dark verdict, or the
        # case proves nothing) and be back at the end
        flip_problem = ""
        if flip_at is not None and not (ends and min(ends) < flip_at):
            flip_problem = f"the early dark verdict did not come before the page turned light at {flip_at} ms"
        # what covered the page (the theme, or the flat fallback colour of fallback.js), first and last
        covers = [c["t"] for c in changes if c["what"] == "add" and c["text"] in (THEME_NODE, FALLBACK_NODE)]
        uncovers = [c["t"] for c in changes if c["what"] == "remove" and c["text"] in (THEME_NODE, FALLBACK_NODE)]
        revisit_problem = ""
        if case in REVISIT_UNTOUCHED and covers:
            revisit_problem = f"a revisited dark page was covered from {min(covers)} ms to {max(uncovers) if uncovers else 'the end'} (theme or fallback colour): it must not be touched"
        # fade: the page's own transitions must never show the light page after the dark one (and it must
        # have been seen dark at all, or the case proves nothing)
        fade_problem = ""
        if case == "fade" and (report.get("lightAgain") or not report.get("everDark")):
            fade_problem = "the page faded back to light after it was dark" if report.get("lightAgain") else "the page was never seen dark"
        # wake: the first visit must have been themed too, or the second proves nothing about waking
        wake_problem = ""
        if case == "wake" and not report.get("first", {}).get("themed"):
            wake_problem = "the first visit was not themed: the extension never ran, so the second visit proves nothing"
        # darkpoke: every look at the page without the theme appends a `still` style element to the root
        # (withoutTheme), so the number of them is the number of looks. Content that changes all the time
        # must not set the watch looking, and a look must not set the next one going
        looks = sum(1 for c in changes if c["what"] == "add" and c["text"] == STILL_NODE)
        watch_problem = f"the dark watch looked {looks} times, at most 2 expected (the verdict's, and the one for the class change)" if case == "darkpoke" and looks > 2 else ""
        # a case that expects an untouched page would pass just as well with no build there at all
        absent_problem = "the debug build never ran on this page, so the case proves nothing" if marks and not report.get("debugBuild") else ""
        verdict = "ok" if report["finalThemed"] == want and not leftover and not flip_problem and not revisit_problem and not fade_problem and not wake_problem and not watch_problem and not absent_problem else "WRONG"
        failures += verdict == "WRONG"
        print(f"[{case}] {verdict}: expected {'themed' if want else 'left alone'}; {json.dumps(report)}")
        if leftover:
            print(f"[{case}]   left on the page: {leftover}")
        if flip_problem:
            print(f"[{case}]   {flip_problem}")
        if revisit_problem:
            print(f"[{case}]   {revisit_problem}")
        if fade_problem:
            print(f"[{case}]   {fade_problem}")
        if wake_problem:
            print(f"[{case}]   {wake_problem}")
        if watch_problem:
            print(f"[{case}]   {watch_problem}")
        if absent_problem:
            print(f"[{case}]   {absent_problem}")
        if case in WATCH_CASES:
            print(f"[{case}]   looks at the page without the theme: {looks}")
        if case in DARK_SCHEME_CASES:
            # the timeline of the second visit, in ms from the page's first script. For a page that is
            # white from its first byte (revisitturned) the time before the first cover is the time it
            # was bright, as headless cannot paint a frame to look at
            print(f"[{case}]   second visit: covered first at {min(covers) if covers else 'never'} ms, last uncovered at {max(uncovers) if uncovers else 'never'} ms")
        if not want and starts and ends:
            # the theme goes on before the verdict; how long it stayed is what a person would see
            print(f"[{case}]   theme on the page for {max(ends) - min(starts)} ms (the page was left alone after that)")
        if flip_at is not None and starts:
            back = max(starts)
            print(f"[{case}]   page bright from {flip_at} ms until the theme came back at {back} ms: {back - flip_at} ms"
                  if back > flip_at else f"[{case}]   the theme never came back after the flip at {flip_at} ms")
        if not want or flip_at is not None or case in DARK_SCHEME_CASES:
            print(f"[{case}]   changes ({len(changes)}): " + "; ".join(f"{c['t']}ms {c['what']} {c['text']}" for c in changes))
    print(f"{len(cases)} cases: {failures} wrong or without a report, {unjudged} not judged (no dark scheme, or another viewport)")
    return 1 if failures or unjudged else 0


if __name__ == "__main__":
    sys.exit(main())
