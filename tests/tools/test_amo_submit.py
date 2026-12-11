"""Unit tests for tools/amo_submit.py (the payload builders; the API calls need a real AMO account).

    python3 -m unittest discover -s tests/tools
"""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import amo_submit as amo  # noqa: E402

LISTING = amo.load_listing()


class Translated(unittest.TestCase):
    def test_other_locales_are_nulled_so_old_translations_do_not_survive(self):
        existing = {"en-US": "old", "de": "Dunkler Modus mit Dark Reader", "fr": None}
        self.assertEqual(amo.translated("new", "en-US", existing), {"en-US": "new", "de": None, "fr": None})

    def test_without_existing_values(self):
        self.assertEqual(amo.translated("new", "en-US"), {"en-US": "new"})


class Payloads(unittest.TestCase):
    def test_addon_payload_carries_the_listing_fields(self):
        body = amo.addon_payload(LISTING, "Some **text**\n", {"summary": {"de": "alt"}})
        # "myeyes" belongs to another author on AMO: no slug is sent unless one is named
        self.assertNotIn("slug", body)
        self.assertEqual(amo.addon_payload(dict(LISTING, slug="x"), "d", {})["slug"], "x")
        self.assertEqual(body["summary"], {"de": None, "en-US": LISTING["summary"]})
        self.assertEqual(body["description"], {"en-US": "Some **text**"})
        self.assertEqual(body["categories"], {"firefox": ["appearance"]})
        json.dumps(body)  # serializable

    def test_version_payload_is_desktop_only_and_licensed(self):
        body = amo.version_payload(LISTING, "abc-123", "notes\n", "First listed version")
        self.assertEqual(body["upload"], "abc-123")
        self.assertEqual(body["license"], "MIT")
        self.assertEqual(body["compatibility"], ["firefox"])
        self.assertEqual(body["approval_notes"], "notes")
        self.assertEqual(body["release_notes"], {"en-US": "First listed version"})


class ListingFiles(unittest.TestCase):
    def test_every_file_the_listing_names_exists(self):
        for name in [LISTING["icon"]] + [s["file"] for s in LISTING["screenshots"]]:
            self.assertTrue(os.path.exists(os.path.join(amo.ROOT, name)), name)

    def test_summary_fits_amo_limit(self):
        self.assertLessEqual(len(LISTING["summary"]), 250)


if __name__ == "__main__":
    unittest.main()
