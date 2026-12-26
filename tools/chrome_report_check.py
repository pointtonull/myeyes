#!/usr/bin/env -S uv run --script --quiet
# /// script
# requires-python = ">=3.9"
# dependencies = ["pyobjc-framework-Cocoa", "pyobjc-framework-Quartz", "pyobjc-framework-ApplicationServices"]
# ///
"""Does the report page work in Chrome? (adr/0013: "Not tried: Chrome")

Drives the throwaway Chrome 159 of `chrome.ui_check` through its real UI, with that tool's screen guard (it waits until the
keyboard has been idle, checks Chrome is still in front before every step, and gives the screen back):

    chrome.ui_check launch
    chrome.ui_check load <folder with the built manifest.json>      # unzip the release zip to test what goes up
    chrome.ui_check card "MyEyes!"
    tools/chrome_report_check.py [--send]
    chrome.ui_check teardown

It shows a dark loopback page, presses the toolbar button (that grants `activeTab`), presses the report button in the
popup, and reads the report page that opens: the screenshot, the details with the extension's version, the buttons.
With --send it also writes a note and presses "Send to the author", which POSTS TO THE LIVE RECEIVER (adr/0013: it mails
the author, 20 a day at most; the subject is "MyEyes! report: 127.0.0.1:PORT"): once per release, not in a loop. The
send counts as done when the page says "Sent." or has become the thank-you page.
Prints JSON, exit 1 when a step failed, 3 when the keyboard was in use (nothing more was sent).
"""
import argparse
import importlib.machinery
import importlib.util
import json
import sys
from pathlib import Path


def load_ui_check():
    """chrome.ui_check is a script with no .py in its name: load it as a module, as it loads foxmcp.ax."""
    path = Path.home() / "bin" / "chrome.ui_check"
    loader = importlib.machinery.SourceFileLoader("chrome_ui_check", str(path))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    assert spec is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[loader.name] = module
    loader.exec_module(module)
    return module


ui = load_ui_check()

NOTE = "Test from tools/chrome_report_check.py (Chrome), please ignore."
# the title is the path: ui.visit waits for the tab whose title starts with it
PAGE = ("<!doctype html><meta charset=utf-8><meta name=color-scheme content=dark><title>/report-test</title>"
        "<body style=\"background:#111;color:#999;font:16px sans-serif\"><h1>Report test page</h1>"
        "<p>A dark page served from this Mac, only to be reported.</p>"
        "<p style=\"background:#eee;color:#222;padding:8px;width:260px\">A light box, so the style list has something to say.</p>")


def texts(rows):
    return [text for row in rows for text in (row.get("label"), row.get("value")) if text]


def popup_window(pid, known):
    """The id of the window that opened after `known` (the toolbar popup is one)."""
    return ui.wait_for("the popup", lambda: next(iter(ui.new_window_ids(ui.ax("windows", "--pid", pid)["windows"], known)), None), 6, 0.2)


def press_report_button(pid, window, name, screen):
    known = {w["window_id"] for w in ui.ax("windows", "--pid", pid)["windows"]}
    screen.check()
    ui.act("press", pid, window, ui.toolbar_button(pid, window, name))
    popup = popup_window(pid, known)
    rows = ui.wait_for("the report button in the popup", lambda: ui.find(ui.tree(pid, popup, depth=40, cap=1500), role="button",
                                                                          label="This page is broken", contains=True), 10, 0.4)
    button = rows[0]
    if not button.get("is_enabled", True):
        raise ui.Failed("the report button is disabled in the popup")
    screen.check()
    ui.act("press", pid, popup, button)
    return button["label"]


def read_report_page(pid, window):
    """The report page's tree, once its heading is there."""
    def ready():
        rows = ui.tree(pid, window, depth=40, cap=2500)
        return rows if ui.find(rows, role="heading", label="Report this page") else None

    return ui.wait_for("the report page", ready, 15, 0.5)


def check_report_page(rows, version):
    seen = texts(rows)
    problems = []
    if not ui.find(rows, role="image", label="The page with its text made up"):
        problems.append("no screenshot image (the capture gave nothing)")
    for want in (version, "Send to the author", "Open a public GitHub issue"):
        if not any(want in text for text in seen):
            problems.append(f"no {want!r} on the page")
    if problems:
        raise ui.Failed("; ".join(problems) + f"; the page shows: {ui.describe(rows, limit=25)}")
    details = [t for t in seen if version in t][:2]
    return {"screenshot": True, "styles_part": any("What may be wrong" in t for t in seen), "details": details}


def send(pid, window, screen, rows):
    note = ui.only(rows, "note box", role="textArea", label="What looks wrong?") if ui.find(rows, role="textArea") else None
    if note is None:
        raise ui.Failed("no text area on the report page")
    screen.check()
    ui.act("set-value", pid, window, note, value=NOTE)
    button = ui.only(rows, "send button", role="button", label="Send to the author")
    screen.check()
    ui.act("press", pid, window, button)
    # a confirmed send replaces the report page with the thank-you page (ui/thanks) from 0.1.9 on; the 0.1.8 build, and the
    # instant before the replace, say "Sent." on the report page itself
    status = ui.wait_for("the answer after Send", lambda: next(
        (t for t in texts(ui.tree(pid, window, depth=40, cap=2500)) if t.startswith(("Thank you", "Sent.", "Not sent"))), None), 40, 1.0)
    if status.startswith("Not sent"):
        raise ui.Failed(f"the page said {status!r}")
    return status


def main(argv=None):
    doc = __doc__ or ""
    parser = argparse.ArgumentParser(description=doc.split("\n\n")[0], epilog=doc.split("\n\n", 1)[-1],
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--name", default="MyEyes", help="a piece of the toolbar button's title")
    parser.add_argument("--version", default="0.1.8", help="the version the report page's details must show")
    parser.add_argument("--send", action="store_true", help="also press Send to the author (posts to the live receiver)")
    parser.add_argument("--idle", type=float, default=10.0)
    parser.add_argument("--wait", type=float, default=180.0)
    args = parser.parse_args(argv)

    state = ui.read_state()
    pid, window = state["pid"], state["window"]
    results = []
    server, port = ui.start_pages(pages={"/report-test": PAGE})
    try:
        ui.visit(pid, window, f"http://127.0.0.1:{port}", "/report-test")
        with ui.Screen(ui.SystemIO(), pid, args.idle, args.wait, ui.log) as screen:
            def popup_step():
                return f"pressed {press_report_button(pid, window, args.name, screen)!r}"

            ui.run_step(results, "popup", popup_step)
            if results[-1]["ok"]:
                rows = []

                def page_step():
                    rows.extend(read_report_page(pid, window))
                    return check_report_page(rows, args.version)

                ui.run_step(results, "report page", page_step)
                if args.send and results[-1]["ok"]:
                    ui.run_step(results, "send", lambda: send(pid, window, screen, rows))
    except ui.Interrupted as exc:
        ui.log(f"not done: {exc}")
        return 3
    except (ui.Failed, ui.subprocess.TimeoutExpired) as exc:
        ui.log(f"failed: {exc}")
        return 1
    finally:
        server.shutdown()
    ok = all(step["ok"] for step in results)
    print(json.dumps({"ok": ok, "port": port, "steps": results}, indent=1, ensure_ascii=False))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
