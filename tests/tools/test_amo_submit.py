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


class ForAmo(unittest.TestCase):
    def test_headings_become_bold_paragraphs(self):
        self.assertEqual(amo.for_amo("# Title\n\ntext\n\n## Part\nmore"), "**Title**\n\ntext\n\n**Part**\n\nmore")

    def test_a_list_after_a_paragraph_line_gets_a_blank_line(self):
        self.assertEqual(amo.for_amo("**Head**\n- a\n- b\n\n1. c\n2. d"), "**Head**\n\n- a\n- b\n\n1. c\n2. d")

    def test_text_that_is_already_fine_is_unchanged(self):
        self.assertEqual(amo.for_amo("one\n\n- a\n- b\n"), "one\n\n- a\n- b")


class Payloads(unittest.TestCase):
    def test_addon_payload_carries_the_listing_fields(self):
        body = amo.addon_payload(LISTING, "Some **text**\n", {"summary": {"de": "alt"}})
        self.assertEqual(body["slug"], "myeyes-dark-mode")  # "myeyes" belongs to another author on AMO
        without_slug = {k: v for k, v in LISTING.items() if k != "slug"}
        self.assertNotIn("slug", amo.addon_payload(without_slug, "d", {}))
        self.assertEqual(body["summary"], {"de": None, "en-US": LISTING["summary"]})
        self.assertEqual(body["description"], {"en-US": "Some **text**"})
        self.assertEqual(body["categories"], {"firefox": ["appearance"]})
        json.dumps(body)  # serializable

    def test_second_run_reads_the_url_fields_as_amo_returns_them(self):
        # AMO answers homepage and support_url as {"url": {locale: url}, "outgoing": {...}}
        existing = {"homepage": {"url": {"en-US": "https://x"}, "outgoing": {"en-US": "https://out"}},
                    "support_url": {"url": {"en-US": "https://y", "de": "https://z"}, "outgoing": {}}}
        body = amo.addon_payload(LISTING, "d", existing)
        self.assertEqual(body["homepage"], {"en-US": LISTING["homepage"]})
        self.assertEqual(body["support_url"], {"de": None, "en-US": LISTING["support_url"]})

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
