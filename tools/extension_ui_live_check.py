#!/usr/bin/env python3
"""Check that Filter+ gives 1Password's own controls their colours back, in a real Firefox (adr/0022).

Launches a THROWAWAY headless Firefox (web-ext's temp profile, never your own) with a copy of the debug build whose
default engine is set to the one asked for, and loads one local test page. Once the theme is on, the page does what
1Password does: it makes `com-1password-button` and `com-1password-uso` (a popover) hosts with CLOSED shadow roots,
attaches them, and only then puts a fixed `#op-button` and an `<iframe>` inside. It reads back, from inside the
browser, what the engine did, and posts it.

    python3 tools/extension_ui_live_check.py --build-dir /tmp/scratch/build/debug/firefox            # Filter+
    python3 tools/extension_ui_live_check.py --build-dir ... --engine dynamicTheme                  # must not touch them

Filter+: the page is themed with `data-darkreader-mode="filter"`, and both leaves carry the re-invert and stay where
they were put (a filter on a host would move the fixed button). Dynamic: nothing is added inside the roots.

Needs the debug build (`node tasks/cli.js build --debug --firefox`), the devDependency web-ext and Firefox.
Python standard library only. Exit 1 when any expectation fails.
"""
import argparse
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from auto_live_check import FIREFOX_MAC, REPO  # noqa: E402
from control_live_check import run  # noqa: E402

REVERSED = "invert(1) hue-rotate(180deg)"
BUTTON_AT = [340, 60, 31, 18]

PAGE = """<!doctype html><meta charset=utf-8><title>extension ui check</title>
<style>body{margin:0;padding:24px;background:#fff;color:#111;font:16px sans-serif}input{width:300px}</style>
<p>Email <input id=field></p>
<script>
// what 1Password's injected.css does to its hosts (there from a user-origin sheet; an author rule is as good here)
const host = (tag) => {
    const el = document.createElement(tag);
    el.style.cssText = 'all: initial !important; position: fixed !important; z-index: 2147483647 !important';
    return {el, root: el.attachShadow({mode: 'closed'})};
};
const rect = (el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
const filterOf = (el) => getComputedStyle(el).filter;

addEventListener('load', () => setTimeout(() => {
    // a field gets focus: the button's host is made, attached, and then filled
    const b = host('com-1password-button');
    document.body.append(b.el);
    const btn = document.createElement('button');
    btn.id = 'op-button';
    btn.style.cssText = 'all: initial; display: block; position: fixed; top: 60px; left: 340px; width: 31px; height: 18px; background: #141414';
    b.root.append(btn);
    // the sign-in popover: a top-layer host holding an iframe
    const u = host('com-1password-uso');
    u.el.setAttribute('popover', 'manual');
    document.body.append(u.el);
    u.el.showPopover();
    const frame = document.createElement('iframe');
    frame.id = 'op-universal-sign-on';
    frame.src = 'data:text/html,' + encodeURIComponent('<body style="margin:0;background:#141414">');
    frame.style.cssText = 'position: fixed; top: 100px; left: 100px; width: 200px; height: 60px; border: 0';
    u.root.append(frame);
    setTimeout(() => {
        const out = {
            mode: document.documentElement.getAttribute('data-darkreader-mode'),
            htmlFilter: filterOf(document.documentElement),
            buttonFilter: filterOf(btn), frameFilter: filterOf(frame),
            hostFilters: [filterOf(b.el), filterOf(u.el)],
            buttonRect: rect(btn), popoverOpen: u.el.matches(':popover-open'),
            styles: [b.root.querySelectorAll('style').length, u.root.querySelectorAll('style').length],
        };
        fetch('/report', {method: 'POST', body: JSON.stringify(out)});
    }, 1200);
}, __SETTLE__));
</script>"""


def scratch_build(build_dir: Path, engine: str) -> Path:
    """A copy of the build whose default theme engine is `engine`: the page's own setting never changes."""
    copy = Path(tempfile.mkdtemp(prefix="extension-ui-build-")) / "firefox"
    shutil.copytree(build_dir, copy)
    bg = copy / "background/index.js"
    text = bg.read_text()
    old = "engine: ThemeEngine.dynamicTheme,"
    if text.count(old) != 1:
        raise SystemExit(f"{bg}: expected one `{old}`, found {text.count(old)}")
    bg.write_text(text.replace(old, f"engine: ThemeEngine.{engine},"))
    return copy


def judge(report: dict, engine: str) -> list[str]:
    """What is wrong with the report, one line each."""
    problems = []
    if engine == "cssFilter":
        if report["mode"] != "filter":
            problems.append(f"the page was not in Filter+ (mode {report['mode']!r})")
        if "invert" not in report["htmlFilter"]:
            problems.append(f"html has no invert ({report['htmlFilter']!r}): Filter+ is not what ran")
        for name in ("buttonFilter", "frameFilter"):
            if report[name] != REVERSED:
                problems.append(f"{name} is {report[name]!r}, want {REVERSED!r}")
        if report["styles"] != [1, 1]:
            problems.append(f"rules inside the roots: {report['styles']}, want one each")
    else:
        if report["mode"] != "dynamic":
            problems.append(f"the page was not in Dynamic (mode {report['mode']!r})")
        for name in ("buttonFilter", "frameFilter"):
            if report[name] != "none":
                problems.append(f"{name} is {report[name]!r}, want 'none': Dynamic must leave them alone")
        if report["styles"] != [0, 0]:
            problems.append(f"rules inside the roots: {report['styles']}, want none")
    if report["hostFilters"] != ["none", "none"]:
        problems.append(f"a host got a filter: {report['hostFilters']}")
    if report["buttonRect"] != BUTTON_AT:
        problems.append(f"the fixed button moved: {report['buttonRect']}, want {BUTTON_AT}")
    if not report["popoverOpen"]:
        problems.append("the popover host did not open")
    return problems


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--build-dir", type=Path, default=REPO / "build/debug/firefox")
    ap.add_argument("--engine", choices=["cssFilter", "dynamicTheme"], default="cssFilter")
    ap.add_argument("--firefox", default=FIREFOX_MAC if Path(FIREFOX_MAC).exists() else None)
    ap.add_argument("--timeout", type=int, default=90)
    args = ap.parse_args()
    if not (args.build_dir / "manifest.json").exists() or not (REPO / "node_modules/.bin/web-ext").exists():
        print(f"need a debug build in {args.build_dir} and web-ext: npm install && node tasks/cli.js build --debug --firefox", file=sys.stderr)
        return 2
    copy = scratch_build(args.build_dir, args.engine)
    try:
        report = run(copy, args.firefox, args.timeout, PAGE)
    finally:
        shutil.rmtree(copy.parent, ignore_errors=True)
    if report is None:
        return 2
    print(report)
    problems = judge(report, args.engine)
    for line in problems:
        print(f"FAIL {line}")
    print("PASS" if not problems else "FAIL")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
