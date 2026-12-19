"""Unit tests for tools/chromium_launch.py (the argv, the ps parser, the temp-profile guard).

    python3 -m unittest discover -s tests/tools
"""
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

    def test_no_flag_that_the_browser_rule_bans(self):
        for dark in (False, True):
            for arg in self.args(dark):
                for banned in cl.FORBIDDEN_FLAGS:
                    self.assertFalse(arg.startswith(banned), arg)

    def test_the_window_is_placed_off_screen(self):
        self.assertIn(f"--window-position={cl.OFFSCREEN_POSITION}", self.args())

    def test_dark_scheme_is_asked_with_force_dark_mode(self):
        # preferredColorScheme=1 was tried first and the page still saw light (probe, 2026-12-19)
        self.assertIn("--force-dark-mode", self.args(True))
        self.assertNotIn("--force-dark-mode", self.args(False))
        for dark in (False, True):
            self.assertFalse([a for a in self.args(dark) if a.startswith("--blink-settings=preferredColorScheme")])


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


class TempProfileGuard(unittest.TestCase):
    def test_only_a_chromium_profile_inside_the_temp_dir(self):
        inside = Path(tempfile.gettempdir()) / "chromium-profile-xyz"
        self.assertTrue(cl.is_temp_profile(inside))
        self.assertFalse(cl.is_temp_profile(Path(tempfile.gettempdir()) / "other-xyz"))
        self.assertFalse(cl.is_temp_profile(Path.home() / "chromium-profile-xyz"))
        self.assertFalse(cl.is_temp_profile("/chromium-profile-xyz"))


if __name__ == "__main__":
    unittest.main()
