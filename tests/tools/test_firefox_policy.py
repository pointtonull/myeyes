"""Unit tests for tools/firefox_policy.py (the pure parts; `verify` needs a real Firefox).

    python3 -m unittest discover -s tests/tools
"""
import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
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


FF = "/usr/lib/firefox-esr/firefox-esr"
PROFILE = "/tmp/myeyes-verify-ab12cd"


def ps_line(pid, *, exe=FF, flag="--profile", profile=PROFILE):
    return f"{pid:>6} {exe} --headless --no-remote {flag} {profile} about:blank"


class ParsePs(unittest.TestCase):
    def test_finds_the_firefox_on_this_profile(self):
        self.assertEqual(fp.parse_ps(ps_line(4321), PROFILE), [4321])

    def test_single_dash_and_trailing_slash_forms(self):
        out = "\n".join([ps_line(1, flag="-profile"), ps_line(2, profile=PROFILE + "/")])
        self.assertEqual(fp.parse_ps(out, PROFILE), [1, 2])
        self.assertEqual(fp.parse_ps(ps_line(3), PROFILE + "/"), [3])

    def test_the_whole_path_must_match_not_a_prefix(self):
        self.assertEqual(fp.parse_ps(ps_line(1, profile=PROFILE + "2"), PROFILE), [])
        self.assertEqual(fp.parse_ps(ps_line(1), PROFILE + "2"), [])
        self.assertEqual(fp.parse_ps(ps_line(1, profile="/home/u" + PROFILE), PROFILE), [])

    def test_his_own_firefox_has_no_such_profile(self):
        self.assertEqual(fp.parse_ps(f" 25726 {FF}\n 25727 {FF} -profile /home/u/.mozilla/firefox/x.default\n", PROFILE), [])

    def test_the_path_is_not_a_regex(self):
        self.assertEqual(fp.parse_ps(ps_line(1, profile="/tmp/aXb"), "/tmp/a.b"), [])

    def test_only_a_firefox_matches(self):
        # a Claude session whose prompt quotes the argv, or a shell running a command that mentions it
        claude = f"47396 claude Work on this task: Firefox with --profile {PROFILE} here"
        shell = f"47397 /bin/sh -c pgrep -f 'firefox --profile {PROFILE}'"
        self.assertEqual(fp.parse_ps(f"{claude}\n{shell}\n", PROFILE), [])

    def test_ignores_junk_lines(self):
        self.assertEqual(fp.parse_ps("garbage\n\n   \n12\n" + ps_line(9), PROFILE), [9])


class StopFirefox(unittest.TestCase):
    """A fake `firefox` (a symlink to sh, so ps shows a firefox argv; macOS kills a COPY of a system
    binary, and a python symlink re-execs as Python.app) in its own session, as an update relaunch is:
    the launcher `verify` started is already gone, or its process group does not contain it."""

    def setUp(self):
        self.bin_dir = tempfile.mkdtemp(prefix="fp-test-")
        os.symlink("/bin/sh", os.path.join(self.bin_dir, "firefox"))
        self.spawned = []
        self.dirs = [self.bin_dir]
        self.graces = fp.TERM_GRACE, fp.KILL_GRACE

    def tearDown(self):
        fp.TERM_GRACE, fp.KILL_GRACE = self.graces
        for p in self.spawned:
            if p.poll() is None:
                p.kill()
            p.wait()
            if p.stdin:
                p.stdin.close()
        for d in self.dirs:
            shutil.rmtree(d, ignore_errors=True)

    def fake_firefox(self, script="read x"):
        profile = tempfile.mkdtemp(prefix="myeyes-verify-")
        with open(os.path.join(profile, "prefs.js"), "w") as handle:
            handle.write("x")
        self.dirs.append(profile)
        # `read` blocks on the pipe that is never written: no child process, the argv stays the shell's
        p = subprocess.Popen([os.path.join(self.bin_dir, "firefox"), "-c", script, "--profile", profile, "about:blank"],
                             stdin=subprocess.PIPE, start_new_session=True)
        self.spawned.append(p)
        for _ in range(40):  # until ps lists it with the argv, not the fork's copy of ours
            if p.pid in fp.running_on(profile):
                break
            time.sleep(0.1)
        return p, profile

    def launcher(self, *command):
        p = subprocess.Popen(command or ["sleep", "60"], start_new_session=True)
        self.spawned.append(p)
        return p

    def test_kills_a_relaunched_firefox_after_its_launcher_exited(self):
        # the case `proc.poll() is None` missed: the launcher is gone, the relaunched Firefox is not
        relaunched, profile = self.fake_firefox()
        bystander, other_profile = self.fake_firefox()
        launcher = self.launcher("true")
        launcher.wait()
        self.assertEqual(fp.running_on(profile), [relaunched.pid])

        fp.stop_firefox(launcher, profile)

        self.assertIsNotNone(relaunched.wait(timeout=5))
        self.assertFalse(os.path.exists(profile), "the throwaway profile is deleted")
        self.assertIsNone(bystander.poll(), "a Firefox on another profile is left alone")
        self.assertTrue(os.path.exists(other_profile), "and so is its profile")
        self.assertEqual(fp.running_on(profile), [])

    def test_kills_the_launcher_and_a_firefox_outside_its_group(self):
        relaunched, profile = self.fake_firefox()
        launcher = self.launcher()

        fp.stop_firefox(launcher, profile)

        self.assertIsNotNone(launcher.poll())
        self.assertIsNotNone(relaunched.wait(timeout=5))
        self.assertFalse(os.path.exists(profile))

    def test_nothing_left_to_kill_still_deletes_the_profile(self):
        profile = tempfile.mkdtemp(prefix="myeyes-verify-")
        self.dirs.append(profile)
        launcher = self.launcher("true")
        launcher.wait()
        fp.stop_firefox(launcher, profile)
        self.assertFalse(os.path.exists(profile))

    def test_a_firefox_that_ignores_sigterm_gets_sigkill(self):
        stubborn, profile = self.fake_firefox("trap '' TERM; read x")
        fp.TERM_GRACE, fp.KILL_GRACE = 1.0, 3.0
        fp.stop_firefox(self.launcher("true"), profile)
        self.assertIsNotNone(stubborn.wait(timeout=5))
        self.assertFalse(os.path.exists(profile))

    def test_a_firefox_that_survives_everything_keeps_its_profile(self):
        stubborn, profile = self.fake_firefox("trap '' TERM; read x")
        fp.TERM_GRACE, fp.KILL_GRACE = 0.5, 0.0  # SIGKILL never gets its turn
        with contextlib.redirect_stderr(io.StringIO()) as err:
            fp.stop_firefox(self.launcher("true"), profile)
        self.assertIsNone(stubborn.poll())
        self.assertTrue(os.path.exists(profile), "a profile a live Firefox writes to is not deleted")
        self.assertIn(profile, err.getvalue())


if __name__ == "__main__":
    unittest.main()
