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
        self.assertEqual(slc.bright_shares(png(0)), (0, 0))
        self.assertEqual(slc.bright_shares(png(0.25)), (0.25, 0))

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


# eBay's search page on 2026-12-22 before its All Categories box was darkened: 2% of the screen is light, the
# box (a SELECT 160x39 at 929,51 in the 1366x683 viewport) is 97% light
EBAY_LIGHT_BOX_SHOT = (Path(__file__).parent / "fixtures" / "ebay-top-light-box.png").read_bytes()
EBAY_BOX = {"x": 929, "y": 51, "width": 160, "height": 39}
LABEL = "All Categories box"


def dark_page_with_box(box_grey: int, scale: int = 1) -> bytes:
    """A dark 100x100 (CSS px) page with a 40x10 box at 10,20 of the given grey, drawn `scale` times as big."""
    picture = Image.new("RGB", (100 * scale, 100 * scale), (24, 26, 27))
    picture.paste((box_grey,) * 3, (10 * scale, 20 * scale, 50 * scale, 30 * scale))
    out = io.BytesIO()
    picture.save(out, "PNG")
    return out.getvalue()


BOX = {"x": 10, "y": 20, "width": 40, "height": 10}


class NamedElements(unittest.TestCase):
    def test_a_light_box_under_a_dark_page_fails_though_the_page_passes(self):
        page = slc.bright_shares(EBAY_LIGHT_BOX_SHOT)[0]
        box = slc.element_share(EBAY_LIGHT_BOX_SHOT, EBAY_BOX, slc.VIEWPORT)

        self.assertLess(page, slc.BRIGHT_LIMIT)
        self.assertEqual(slc.judge(seen(), page)[0], "ok")  # what the check said before it named elements
        self.assertGreater(box, 0.9)
        verdict, why = slc.judge(seen(), page, {LABEL: box})
        self.assertEqual(verdict, "FAIL")
        self.assertIn(LABEL, why)
        self.assertIn("97%", why)

    def test_a_dark_box_passes(self):
        box = slc.element_share(dark_page_with_box(60), BOX, [100, 100])
        self.assertEqual(box, 0)
        self.assertEqual(slc.judge(seen(), 0.0, {LABEL: box}), ("ok", "themed"))

    def test_a_box_with_only_its_text_light_passes(self):
        picture = Image.new("RGB", (100, 100), (24, 26, 27))
        picture.paste((255, 255, 255), (12, 22, 22, 28))  # 60 of 400 pixels, 15%
        out = io.BytesIO()
        picture.save(out, "PNG")
        self.assertAlmostEqual(slc.element_share(out.getvalue(), BOX, [100, 100]), 0.15)

    def test_the_crop_follows_a_picture_bigger_than_the_viewport(self):
        light, dark = dark_page_with_box(240, scale=2), dark_page_with_box(60, scale=2)
        self.assertEqual(slc.element_share(light, BOX, [100, 100]), 1)
        self.assertEqual(slc.element_share(dark, BOX, [100, 100]), 0)

    def test_only_the_part_on_the_screen_is_judged(self):
        half_out = {"x": 10, "y": -5, "width": 40, "height": 20}  # its top 5 px above the screen
        self.assertEqual(slc.element_share(dark_page_with_box(240), half_out, [100, 100]), 0)
        self.assertEqual(slc.element_share(dark_page_with_box(240), {**BOX, "y": 20, "height": 20}, [100, 100]), 0.5)
        for gone in ({**BOX, "y": 120}, {**BOX, "x": -60}, {**BOX, "y": -20}):
            self.assertIsNone(slc.element_share(dark_page_with_box(240), gone, [100, 100]))

    def test_an_element_never_on_the_screen_is_not_judged(self):
        verdict, why = slc.judge(seen(), 0.0, {LABEL: None})
        self.assertEqual(verdict, "NOT JUDGED")
        self.assertIn(LABEL, why)

    def test_a_failure_outranks_a_missing_element(self):
        self.assertEqual(slc.judge(seen(), 0.5, {LABEL: None})[0], "FAIL")
        self.assertEqual(slc.judge(seen(), 0.0, {LABEL: 0.9, "Other": None})[0], "FAIL")

    def test_a_page_that_did_not_load_is_not_judged_whatever_its_elements_say(self):
        self.assertEqual(slc.judge(seen(loaded=False), 0.0, {LABEL: 0.9})[0], "NOT JUDGED")

    def test_the_report_judges_the_box_on_the_shot_that_shows_it(self):
        light, dark = dark_page_with_box(240), dark_page_with_box(60)

        def shot_of(view: str, png_bytes: bytes, boxes: dict) -> dict:
            return {"view": view, "styles": "", "boxes": boxes,
                    "png": "data:image/png;base64," + base64.b64encode(png_bytes).decode()}

        scrolled_away = shot_of("below", dark, {LABEL: None})
        with tempfile.TemporaryDirectory() as out, contextlib.redirect_stdout(io.StringIO()) as printed:
            report = {"name": "ebay", "seen": seen(viewport=[100, 100]),
                      "shots": [shot_of("top", light, {LABEL: BOX}), scrolled_away]}
            self.assertEqual(slc.report_site(report, Path(out)), "FAIL")
            report["shots"][0] = shot_of("top", dark, {LABEL: BOX})
            self.assertEqual(slc.report_site(report, Path(out)), "ok")
            report["shots"][0] = shot_of("top", dark, {LABEL: None})
            self.assertEqual(slc.report_site(report, Path(out)), "NOT JUDGED")
        self.assertIn(f"{LABEL} 100%", printed.getvalue())
        self.assertIn(f"{LABEL} 0%", printed.getvalue())
        self.assertIn(f"{LABEL} not seen", printed.getvalue())


PHOTO = {"x": 10, "y": 20, "width": 40, "height": 30}  # 1200 of the 10000 pixels of a 100x100 page


def page_with_photo(grey: int, scale: int = 1, white_rows: float = 0.0) -> bytes:
    """A dark 100x100 (CSS px) page with PHOTO painted the given grey, its top `white_rows` share pure white."""
    picture = Image.new("RGB", (100 * scale, 100 * scale), (24, 26, 27))
    x, y, w, h = (PHOTO[key] * scale for key in ("x", "y", "width", "height"))
    picture.paste((grey,) * 3, (x, y, x + w, y + h))
    if white_rows:
        picture.paste((255, 255, 255), (x, y, x + w, y + round(h * white_rows)))
    out = io.BytesIO()
    picture.save(out, "PNG")
    return out.getvalue()


class PhotosLeftAlone(unittest.TestCase):
    """adr/0014: a photograph the triage gave no verdict is drawn as the site sent it, so its pixels do not decide."""

    def test_a_light_photo_is_left_out_and_counted_apart(self):
        outside, inside = slc.bright_shares(page_with_photo(200), [PHOTO], [100, 100])
        self.assertEqual(outside, 0)
        self.assertAlmostEqual(inside, 0.12)
        self.assertEqual(slc.bright_shares(page_with_photo(200), [], [100, 100]), (0.12, 0))  # none named: all counts

    def test_a_photo_that_is_mostly_white_still_counts(self):
        self.assertEqual(slc.bright_shares(page_with_photo(255), [PHOTO], [100, 100]), (0.12, 0))
        # the triage dims an image with 0.3 near white or more; below that it leaves it, as a pale sky or backdrop is
        self.assertAlmostEqual(slc.bright_shares(page_with_photo(120, white_rows=0.2), [PHOTO], [100, 100])[1], 0.024)
        self.assertEqual(slc.bright_shares(page_with_photo(120, white_rows=0.4), [PHOTO], [100, 100]), (0.048, 0))

    def test_only_the_light_pixels_of_a_photo_are_its_share(self):
        outside, inside = slc.bright_shares(page_with_photo(60, white_rows=0.2), [PHOTO], [100, 100])
        self.assertEqual(outside, 0)
        self.assertAlmostEqual(inside, 0.024)  # 6 white rows of the photo's 30, over its 40 columns

    def test_light_pixels_outside_every_photo_still_count(self):
        picture = Image.open(io.BytesIO(page_with_photo(200)))
        picture.paste((240,) * 3, (60, 60, 80, 80))  # 400 pixels, not in a photo
        out = io.BytesIO()
        picture.save(out, "PNG")
        outside, inside = slc.bright_shares(out.getvalue(), [PHOTO], [100, 100])
        self.assertAlmostEqual(outside, 0.04)
        self.assertAlmostEqual(inside, 0.12)

    def test_the_box_follows_a_bigger_picture_and_stops_at_the_screen_edge(self):
        self.assertAlmostEqual(slc.bright_shares(page_with_photo(200, scale=2), [PHOTO], [100, 100])[1], 0.12)
        # a box over rows -5 to 25 of the page: only its rows 0-25 are on the screen, and the painted photo (rows 20-50)
        # is under its last 5, 200 pixels; the other 1000 are in no box
        outside, inside = slc.bright_shares(page_with_photo(200), [{**PHOTO, "y": -5}], [100, 100])
        self.assertAlmostEqual(inside, 0.02)
        self.assertAlmostEqual(outside, 0.10)

    def test_a_site_of_photographs_passes_on_its_page_not_on_its_pictures(self):
        def report(photos):
            shot = {"view": "top", "styles": "", "photos": photos,
                    "png": "data:image/png;base64," + base64.b64encode(page_with_photo(200)).decode()}
            if photos is None:
                del shot["photos"]
            return {"name": "bbc-news", "seen": seen(viewport=[100, 100]), "shots": [shot]}

        with tempfile.TemporaryDirectory() as out, contextlib.redirect_stdout(io.StringIO()) as printed:
            self.assertEqual(slc.report_site(report([PHOTO]), Path(out)), "ok")
            self.assertEqual(slc.report_site(report(None), Path(out)), "FAIL")  # 12% of the screen, none left out
        self.assertIn("photos left alone top 12%", printed.getvalue())

    def test_the_probe_asks_for_the_images_without_a_verdict(self):
        with tempfile.TemporaryDirectory() as work:
            build = Path(work) / "build"
            (build / "background").mkdir(parents=True)
            (build / "manifest.json").write_text(json.dumps({"name": "MyEyes!", "permissions": []}))
            (build / "background" / "index.html").write_text("<html><head></head></html>")
            copy = slc.probed_copy(build, Path(work) / "copy", "http://127.0.0.1:1/report", "http://127.0.0.1:1/", ["bbc-news"])
            probe = (copy / "background" / "probe.js").read_text()
        self.assertIn(f"const MIN_PHOTO_SIDE = {slc.MIN_PHOTO_SIDE};", probe)
        self.assertIn("img:not([data-myeyes-image])", probe)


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
            self.assertIn("const ELEMENTS = {};", probe)  # arXiv names no element
            self.assertNotIn("#gh-cat", probe)

            ebay = slc.probed_copy(build, Path(work) / "ebay-copy", "http://127.0.0.1:1/report",
                                   "http://127.0.0.1:1/", ["ebay"])
            self.assertIn(f"const ELEMENTS = {json.dumps({'ebay': slc.ELEMENTS['ebay']})};",
                          (ebay / "background" / "probe.js").read_text())
            self.assertEqual((build / "manifest.json").read_text(), manifest)
            self.assertEqual((build / "background" / "index.html").read_text(), page)


if __name__ == "__main__":
    unittest.main()
