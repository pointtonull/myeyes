"""Unit tests for tools/firefox_policy.py (the pure parts; `verify` needs a real Firefox).

    python3 -m unittest discover -s tests/tools
"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import firefox_policy as fp  # noqa: E402

URL = "https://example.test/myeyes-9.9.9.xpi"


class NewestRelease(unittest.TestCase):
    def test_picks_highest_version_numerically(self):
        manifest = {"addons": {fp.ADDON_ID: {"updates": [
            {"version": "0.1.9", "update_link": "a"},
            {"version": "0.1.10", "update_link": "b"},
            {"version": "0.1.2", "update_link": "c"},
        ]}}}
        self.assertEqual(fp.newest_release(manifest), ("0.1.10", "b"))


class Merge(unittest.TestCase):
    def test_adds_entry_to_empty_policy(self):
        out = fp.with_entry({}, URL)
        self.assertEqual(out["policies"]["ExtensionSettings"][fp.ADDON_ID], {
            "installation_mode": "force_installed", "install_url": URL, "private_browsing": True})

    def test_keeps_other_policies_and_other_extensions(self):
        existing = {"policies": {"DisableTelemetry": True, "ExtensionSettings": {
            "*": {"installation_mode": "blocked"}, "other@x": {"installation_mode": "allowed"}}}}
        out = fp.with_entry(existing, URL, "normal_installed")
        self.assertTrue(out["policies"]["DisableTelemetry"])
        self.assertEqual(out["policies"]["ExtensionSettings"]["*"], {"installation_mode": "blocked"})
        self.assertEqual(out["policies"]["ExtensionSettings"]["other@x"], {"installation_mode": "allowed"})
        self.assertEqual(out["policies"]["ExtensionSettings"][fp.ADDON_ID]["installation_mode"], "normal_installed")

    def test_does_not_mutate_its_input_and_is_idempotent(self):
        existing = {"policies": {"X": 1}}
        once = fp.with_entry(existing, URL)
        self.assertEqual(existing, {"policies": {"X": 1}})
        self.assertEqual(fp.with_entry(once, URL), once)

    def test_url_is_replaced_on_reinstall(self):
        once = fp.with_entry({}, URL)
        twice = fp.with_entry(once, URL + "?v2")
        self.assertEqual(twice["policies"]["ExtensionSettings"][fp.ADDON_ID]["install_url"], URL + "?v2")


class Remove(unittest.TestCase):
    def test_removes_entry_and_empty_containers(self):
        self.assertEqual(fp.without_entry(fp.with_entry({}, URL)), {})

    def test_keeps_the_rest(self):
        existing = fp.with_entry({"policies": {"DisableTelemetry": True, "ExtensionSettings": {"o@x": {}}}}, URL)
        out = fp.without_entry(existing)
        self.assertEqual(out, {"policies": {"DisableTelemetry": True, "ExtensionSettings": {"o@x": {}}}})


class DarkScheme(unittest.TestCase):
    def test_sets_the_preference_as_an_integer_default(self):
        out = fp.with_dark_scheme({})
        self.assertEqual(out["policies"]["Preferences"][fp.SCHEME_PREF],
                         {"Value": 0, "Status": "default", "Type": "number"})

    def test_preference_is_one_the_policy_allows(self):
        # Policies.sys.mjs (Firefox 140 and 162) accepts only these prefixes for Preferences
        self.assertTrue(fp.SCHEME_PREF.startswith("layout."))
        self.assertFalse(fp.SCHEME_PREF.startswith("nglayout."))

    def test_keeps_other_preferences_and_policies(self):
        existing = {"policies": {"DisableTelemetry": True, "Preferences": {"browser.x": {"Value": 1}}}}
        out = fp.with_dark_scheme(fp.with_entry(existing, URL))
        self.assertTrue(out["policies"]["DisableTelemetry"])
        self.assertEqual(out["policies"]["Preferences"]["browser.x"], {"Value": 1})
        self.assertIn(fp.ADDON_ID, out["policies"]["ExtensionSettings"])

    def test_does_not_mutate_its_input_and_is_idempotent(self):
        existing = {"policies": {"X": 1}}
        once = fp.with_dark_scheme(existing)
        self.assertEqual(existing, {"policies": {"X": 1}})
        self.assertEqual(fp.with_dark_scheme(once), once)

    def test_removal_undoes_install_and_leaves_nothing_behind(self):
        both = fp.with_dark_scheme(fp.with_entry({}, URL))
        self.assertEqual(fp.without_dark_scheme(fp.without_entry(both)), {})

    def test_removal_keeps_the_rest_of_preferences(self):
        existing = {"policies": {"Preferences": {"browser.x": {"Value": 1}}}}
        out = fp.without_dark_scheme(fp.with_dark_scheme(existing))
        self.assertEqual(out, existing)

    def test_removal_leaves_a_value_somebody_else_chose(self):
        theirs = {"policies": {"Preferences": {fp.SCHEME_PREF: {"Value": 1, "Status": "locked"}}}}
        self.assertEqual(fp.without_dark_scheme(theirs), theirs)

    def test_removal_from_a_policy_without_preferences_is_a_no_op(self):
        self.assertEqual(fp.without_dark_scheme({}), {})
        self.assertEqual(fp.without_dark_scheme({"policies": {"X": 1}}), {"policies": {"X": 1}})


class Files(unittest.TestCase):
    def test_write_keeps_one_backup_of_the_original(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "policies", "policies.json")
            os.makedirs(os.path.dirname(path))
            with open(path, "w") as handle:
                json.dump({"policies": {"X": 1}}, handle)
            fp.write_policy(path, fp.with_entry(fp.read_policy(path), URL))
            fp.write_policy(path, fp.with_entry(fp.read_policy(path), URL + "?2"))
            self.assertEqual(json.load(open(path + ".bak")), {"policies": {"X": 1}})
            self.assertEqual(fp.read_policy(path)["policies"]["X"], 1)

    def test_missing_file_reads_as_empty(self):
        self.assertEqual(fp.read_policy("/nonexistent/policies.json"), {})

    def test_find_installed(self):
        data = {"addons": [{"id": "a@x"}, {"id": fp.ADDON_ID, "version": "1", "active": True}]}
        self.assertEqual(fp.find_installed(data)["version"], "1")
        self.assertIsNone(fp.find_installed({"addons": []}))


if __name__ == "__main__":
    unittest.main()
