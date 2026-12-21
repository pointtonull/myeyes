"""Unit tests for tools/sites_live_check.py: the verdicts and the probed copy, without a browser.

    python3 -m unittest discover -s tests/tools
"""
import base64
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import sites_live_check as slc  # noqa: E402


def png(white: float) -> bytes:
    """A dark 100x100 picture whose top `white` share is white."""
    picture = Image.new("RGB", (100, 100), (24, 26, 27))
    if white:
        picture.paste((255, 255, 255), (0, 0, 100, round(100 * white)))
    out = io.BytesIO()
    picture.save(out, "PNG")
    return out.getvalue()


def seen(**changes) -> dict:
    return {"title": "Kettles", "loaded": True, "themed": True, "viewport": slc.VIEWPORT, **changes}


def shot(view: str, white: float) -> dict:
    return {"view": view, "styles": "", "png": "data:image/png;base64," + base64.b64encode(png(white)).decode()}


class Verdicts(unittest.TestCase):
    def test_the_share_of_light_pixels(self):
        self.assertEqual(slc.bright_share(png(0)), 0)
        self.assertAlmostEqual(slc.bright_share(png(0.25)), 0.25)

    def test_a_dark_page_passes_themed_or_not(self):
        self.assertEqual(slc.judge(seen(), 0.05), ("ok", "themed"))
        self.assertEqual(slc.judge(seen(themed=False), 0.05)[0], "ok")

    def test_a_bright_page_fails_and_says_whether_the_theme_ran(self):
        self.assertEqual(slc.judge(seen(), 0.5), ("FAIL", "still bright"))
        self.assertEqual(slc.judge(seen(themed=False), 0.5), ("FAIL", "still bright, never themed"))

    def test_a_page_without_its_content_is_not_judged_even_when_dark(self):
        for bright in (0.0, 0.9):
            self.assertEqual(slc.judge(seen(loaded=False, title="Robot check"), bright)[0], "NOT JUDGED")

    def test_the_brighter_of_the_two_shots_decides(self):
        with tempfile.TemporaryDirectory() as out, contextlib.redirect_stdout(io.StringIO()):
            report = {"name": "arxiv", "seen": seen(), "shots": [shot("top", 0), shot("below", 0.5)]}
            self.assertEqual(slc.report_site(report, Path(out)), "FAIL")
            self.assertEqual(sorted(os.listdir(out)), ["arxiv-below.png", "arxiv-top.png"])

    def test_a_site_the_probe_could_not_open_is_not_judged(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(slc.report_site({"name": "ebay", "error": "no tab"}, Path("unused")), "NOT JUDGED")

    def test_a_failure_outranks_an_unjudged_site_in_the_exit_code(self):
        self.assertEqual(slc.exit_code(["ok", "ok"]), 0)
        self.assertEqual(slc.exit_code(["ok", "NOT JUDGED"]), 2)
        self.assertEqual(slc.exit_code(["NOT JUDGED", "FAIL"]), 1)


class ProbedCopy(unittest.TestCase):
    def test_only_the_copy_gets_the_probe_and_the_wider_permission(self):
        with tempfile.TemporaryDirectory() as work:
            build = Path(work) / "build"
            (build / "background").mkdir(parents=True)
            manifest = json.dumps({"name": "MyEyes!", "permissions": ["storage"]})
            (build / "manifest.json").write_text(manifest)
            page = "<html><head></head><body></body></html>"
            (build / "background" / "index.html").write_text(page)

            copy = slc.probed_copy(build, Path(work) / "copy", "http://127.0.0.1:1/report",
                                   "http://127.0.0.1:1/", ["arxiv"])

            self.assertIn("management", json.loads((copy / "manifest.json").read_text())["permissions"])
            self.assertIn('<script src="probe.js" defer></script></head>',
                          (copy / "background" / "index.html").read_text())
            probe = (copy / "background" / "probe.js").read_text()
            self.assertIn(json.dumps([["arxiv", *slc.SITES["arxiv"]]]), probe)
            self.assertNotIn(slc.SITES["amazon"][0], probe)
            self.assertEqual((build / "manifest.json").read_text(), manifest)
            self.assertEqual((build / "background" / "index.html").read_text(), page)


if __name__ == "__main__":
    unittest.main()
