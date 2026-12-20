"""Unit tests for tools/amo_submit.py (the payload builders; the API calls need a real AMO account).

    python3 -m unittest discover -s tests/tools
"""
import contextlib
import io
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

    def test_autolinks_lose_the_brackets_amo_would_show(self):
        self.assertEqual(amo.for_amo("Open an issue at <https://github.com/x/y/issues>."),
                         "Open an issue at https://github.com/x/y/issues.")
        self.assertEqual(amo.for_amo("[a](https://x) and 1 < 2 > 0"), "[a](https://x) and 1 < 2 > 0")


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

    def test_policy_payload_is_the_privacy_text_as_amo_renders_it(self):
        self.assertEqual(amo.policy_payload("# Title\n\ntext\n", "en-US"),
                         {"privacy_policy": {"en-US": "**Title**\n\ntext"}})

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

    def test_icon_is_a_square_png(self):
        with open(os.path.join(amo.ROOT, LISTING["icon"]), "rb") as handle:
            head = handle.read(24)
        self.assertEqual(head[:8], b"\x89PNG\r\n\x1a\n")
        width, height = int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")
        self.assertEqual((width, height), (128, 128))

    def test_summary_fits_amo_limit(self):
        self.assertLessEqual(len(LISTING["summary"]), 250)

    def test_approval_notes_fit_amo_limit(self):
        with open(os.path.join(amo.ROOT, "amo", "approval-notes.md"), encoding="utf-8") as handle:
            notes = amo.checked_approval_notes(handle.read())  # exits when over the limit
        self.assertLessEqual(len(notes), 3000)


class ApprovalNotesLimit(unittest.TestCase):
    def test_exactly_the_limit_passes_and_is_stripped(self):
        self.assertEqual(amo.checked_approval_notes("\n" + "a" * 3000 + "\n"), "a" * 3000)

    def test_one_character_over_exits_with_the_count_before_any_upload(self):
        with self.assertRaises(SystemExit) as raised:
            amo.checked_approval_notes("a" * 3001)
        self.assertIn("3001 characters", str(raised.exception))
        self.assertIn("trim 1", str(raised.exception))

    def test_characters_count_not_bytes(self):
        self.assertEqual(len(amo.checked_approval_notes("é" * 3000)), 3000)  # 6000 bytes in UTF-8


class DescriptionOnly(unittest.TestCase):
    def test_patches_the_description_and_nothing_else(self):
        calls = []

        class FakeAmo:
            def call(self, method, path, **kwargs):
                calls.append((method, path, kwargs.get("json")))
                return {"description": {"en-US": "old", "de": "alt"}}

        with contextlib.redirect_stdout(io.StringIO()) as out:
            amo.cmd_description(FakeAmo(), LISTING, dry_run=False)
        self.assertEqual([method for method, _, _ in calls], ["GET", "PATCH"])
        _, path, body = calls[-1]
        self.assertEqual(path, f"addons/addon/{LISTING['guid']}/")
        self.assertEqual(list(body), ["description"])
        self.assertIsNone(body["description"]["de"])
        self.assertIn("MyEyes!", body["description"]["en-US"])
        self.assertIn('"old"', out.getvalue())  # what it replaces stays on screen


if __name__ == "__main__":
    unittest.main()
