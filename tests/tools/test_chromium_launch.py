"""Unit tests for tools/chromium_launch.py (the argv, the ps parser, the temp-profile guard).

    python3 -m unittest discover -s tests/tools
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import chromium_launch as cl  # noqa: E402

PROFILE = "/var/folders/0z/T/chromium-profile-abc123"
CHROMIUM = "/Applications/Chromium.app/Contents/MacOS/Chromium"


class BuildArgs(unittest.TestCase):
    def args(self, dark=False):
        return cl.build_args(Path(PROFILE), Path("/tmp/ext"), "http://127.0.0.1:1/", Path("/tmp/x.log"), dark)

    def test_loads_the_extension_on_the_throwaway_profile_and_ends_with_the_url(self):
        args = self.args()
        self.assertIn(f"--user-data-dir={PROFILE}", args)
        self.assertIn(f"--load-extension={Path('/tmp/ext').resolve()}", args)
        self.assertEqual(args[-1], "http://127.0.0.1:1/")

    def test_only_loopback_is_reachable(self):
        # the release build opens its help page on github.com on every fresh profile (26 fetches in one run)
        for dark in (False, True):
            args = self.args(dark)
            self.assertIn("--proxy-server=http://127.0.0.1:9", args)
            self.assertIn("--host-resolver-rules=MAP * ^NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", args)
            # either of these would undo the proxy layer
            self.assertFalse([a for a in args if a.startswith(("--proxy-bypass-list", "--no-proxy-server"))])

    def test_the_start_url_must_be_loopback(self):
        def build(url):
            return cl.build_args(Path(PROFILE), Path("/tmp/ext"), url, Path("/tmp/x.log"), False)

        self.assertEqual(build("http://localhost:1/")[-1], "http://localhost:1/")  # the `warm` case
        for url in ("https://github.com/pointtonull/myeyes", "http://192.168.1.10:8000/",
                    "http://127.0.0.1@github.com/", "http://localhost.example.com/"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                build(url)

    def test_the_window_is_tall_enough_to_give_pages_firefoxs_viewport(self):
        # headless Chromium takes 139 off the height: 683 asked gave pages 544, and `slow` and `lazy` failed
        for dark in (False, True):
            self.assertIn("--window-size=1366,822", self.args(dark))

    def test_no_flag_that_the_browser_rule_bans(self):
        for dark in (False, True):
            for arg in self.args(dark):
                for banned in cl.FORBIDDEN_FLAGS:
                    self.assertFalse(arg.startswith(banned), arg)

    def test_it_is_headless_and_never_opens_a_window(self):
        # the one waived flag: no window can land on Carlos's screen (a visible one ignored --window-position)
        for dark in (False, True):
            self.assertEqual(self.args(dark)[0], "--headless=new")
            self.assertFalse([a for a in self.args(dark) if a.startswith("--window-position")])

    def test_no_debugging_channel_whatever_the_scheme(self):
        for dark in (False, True):
            self.assertFalse([a for a in self.args(dark) if "remote-debugging" in a or "remote-allow" in a])

    def test_dark_scheme_is_asked_both_ways_and_only_when_wanted(self):
        # either flag may be ignored (the blink setting was, in a visible Chromium): the report says which took
        self.assertIn("--force-dark-mode", self.args(True))
        self.assertIn("--blink-settings=preferredColorScheme=1", self.args(True))
        self.assertNotIn("--force-dark-mode", self.args(False))
        self.assertFalse([a for a in self.args(False) if a.startswith("--blink-settings")])


class Launch(unittest.TestCase):
    def test_runs_the_binary_directly_in_its_own_session_with_nothing_attached(self):
        calls = []
        orig = cl.subprocess.Popen
        cl.subprocess.Popen = lambda cmd, **kw: calls.append((cmd, kw)) or "proc"
        try:
            self.assertEqual(cl.launch(["--headless=new", "http://127.0.0.1:1/"]), "proc")
        finally:
            cl.subprocess.Popen = orig
        cmd, kw = calls[0]
        self.assertEqual(cmd, [str(cl.BINARY), "--headless=new", "http://127.0.0.1:1/"])
        self.assertTrue(kw["start_new_session"])
        self.assertEqual(kw["stdin"], cl.subprocess.DEVNULL)

    def test_the_binary_is_inside_the_chromium_app(self):
        self.assertEqual(cl.BINARY, cl.APP / "Contents/MacOS/Chromium")


class ParsePs(unittest.TestCase):
    def line(self, pid, *parts):
        return f"{pid:>6} " + " ".join(parts)

    def test_finds_the_main_process_and_the_crash_handler(self):
        ps = "\n".join([
            self.line(10, CHROMIUM, f"--user-data-dir={PROFILE}", "--no-first-run"),
            self.line(11, "/x/chrome_crashpad_handler", f"--database={PROFILE}/Crashpad"),
            self.line(12, "/bin/zsh -l"),
        ])
        self.assertEqual(cl.parse_ps(ps, PROFILE), [10, 11])

    def test_another_profile_with_the_same_prefix_is_not_this_one(self):
        ps = self.line(10, CHROMIUM, f"--user-data-dir={PROFILE}9")
        self.assertEqual(cl.parse_ps(ps, PROFILE), [])

    def test_a_line_that_only_mentions_the_path_as_a_word_still_counts_once_delimited(self):
        self.assertEqual(cl.parse_ps(self.line(5, "tail", "-f", f"{PROFILE}/chrome_debug.log"), PROFILE), [5])


class SeedDarkScheme(unittest.TestCase):
    def test_writes_the_dark_browser_colour_scheme_into_the_profile_only(self):
        with tempfile.TemporaryDirectory() as d:
            profile = Path(d) / "chromium-profile-seed"
            prefs = cl.seed_dark_scheme(profile)
            self.assertEqual(prefs, profile / "Default" / "Preferences")
            self.assertEqual(json.loads(prefs.read_text()), {"browser": {"theme": {"color_scheme2": 2}}})
            self.assertEqual(sorted(p.name for p in Path(d).iterdir()), ["chromium-profile-seed"])


class TempProfileGuard(unittest.TestCase):
    def test_only_a_chromium_profile_inside_the_temp_dir(self):
        inside = Path(tempfile.gettempdir()) / "chromium-profile-xyz"
        self.assertTrue(cl.is_temp_profile(inside))
        self.assertFalse(cl.is_temp_profile(Path(tempfile.gettempdir()) / "other-xyz"))
        self.assertFalse(cl.is_temp_profile(Path.home() / "chromium-profile-xyz"))
        self.assertFalse(cl.is_temp_profile("/chromium-profile-xyz"))


if __name__ == "__main__":
    unittest.main()
