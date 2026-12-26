"""Unit tests for tools/live_check_teardown.py (the ps parser, and a real escapee killed by `teardown`).

    python3 -m unittest discover -s tests/tools
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import live_check_teardown as lct  # noqa: E402

FF = "/Applications/Firefox.app/Contents/MacOS/firefox"
PROFILE = "/var/folders/0z/T/firefox-profilequ9Ikz/"


def ps_line(pid: int, port: int, *, exe: str = FF, profile: str | None = PROFILE, extra: str = "") -> str:
    parts = [exe, "-start-debugger-server", str(port + 2), "-foreground", "-no-remote"]
    if profile:
        parts += ["-profile", profile]
    parts += ["--url", f"http://127.0.0.1:{port}/", "--headless", extra]
    return f"{pid:>6} " + " ".join(p for p in parts if p)


class ParsePs(unittest.TestCase):
    def test_finds_this_runs_firefox_and_its_profile(self):
        self.assertEqual(lct.parse_ps(ps_line(55408, 61461), 61461), [(55408, PROFILE)])

    def test_the_whole_url_must_match_not_a_prefix_of_the_port(self):
        self.assertEqual(lct.parse_ps(ps_line(1, 61461), 6146), [])
        self.assertEqual(lct.parse_ps(ps_line(1, 6146), 61461), [])

    def test_the_debugger_port_of_another_run_is_not_the_url(self):
        # ps_line(.., 61459) starts the debugger server on 61461
        self.assertEqual(lct.parse_ps(ps_line(1, 61459), 61461), [])

    def test_his_own_firefox_has_no_url(self):
        self.assertEqual(lct.parse_ps(f" 25726 {FF}\n", 61461), [])

    def test_only_a_firefox_matches(self):
        # the Claude session whose prompt quotes the argv, web-ext itself (`--start-url`)
        claude = "47396 claude Work on this task: Firefox whose argv has --url http://127.0.0.1:61461/ here"
        web_ext = "55190 node web-ext run --start-url http://127.0.0.1:61461/ --arg=--headless"
        self.assertEqual(lct.parse_ps(f"{claude}\n{web_ext}\n", 61461), [])

    def test_a_relaunched_firefox_may_have_no_profile_argument(self):
        self.assertEqual(lct.parse_ps(ps_line(7, 61461, profile=None), 61461), [(7, None)])

    def test_picks_every_match_among_other_lines(self):
        out = "\n".join([ps_line(10, 61461), f"   11 {FF}", ps_line(12, 61461, profile="/tmp/firefox-profileB"), "garbage", ""])
        self.assertEqual(lct.parse_ps(out, 61461), [(10, PROFILE), (12, "/tmp/firefox-profileB")])


class TempProfile(unittest.TestCase):
    def test_only_firefox_profile_dirs_in_the_temp_dir(self):
        tmp = tempfile.gettempdir()
        self.assertTrue(lct.is_temp_profile(f"{tmp}/firefox-profileAbC12/"))
        self.assertFalse(lct.is_temp_profile(f"{tmp}/other-dir"))
        self.assertFalse(lct.is_temp_profile(f"{tmp}"))
        self.assertFalse(lct.is_temp_profile(os.path.expanduser("~/Library/Application Support/Firefox/Profiles/x.default")))
        self.assertFalse(lct.is_temp_profile("/opt/firefox-profileX"))


class Teardown(unittest.TestCase):
    """A fake `firefox` (a symlink to sh, so ps shows a firefox argv; macOS kills a COPY of a system
    binary, and a python symlink re-execs as Python.app) in its own session, as an update relaunch is:
    the process group of web-ext's stand-in does not contain it."""

    def setUp(self):
        self.bin_dir = Path(tempfile.mkdtemp(prefix="lct-test-"))
        (self.bin_dir / "firefox").symlink_to("/bin/sh")
        self.spawned = []
        self.dirs = [self.bin_dir]

    def tearDown(self):
        for p in self.spawned:
            if p.poll() is None:
                p.kill()
            p.wait()
            if p.stdin:
                p.stdin.close()
        for d in self.dirs:
            shutil.rmtree(d, ignore_errors=True)

    def fake_firefox(self, port: int) -> tuple[subprocess.Popen, Path]:
        profile = Path(tempfile.mkdtemp(prefix=lct.PROFILE_PREFIX))
        (profile / "prefs.js").write_text("x")
        self.dirs.append(profile)
        # `read` blocks on the pipe that is never written: no child process, the argv stays the shell's
        p = subprocess.Popen([str(self.bin_dir / "firefox"), "-c", "read x", "-profile", f"{profile}/", "--url", f"http://127.0.0.1:{port}/"],
                             stdin=subprocess.PIPE, start_new_session=True)
        self.spawned.append(p)
        for _ in range(40):  # until ps lists it with the argv, not the fork's copy of ours
            if any(pid == p.pid for pid, _ in lct.running(port)):
                break
            time.sleep(0.1)
        return p, profile

    def web_ext(self) -> subprocess.Popen:
        p = subprocess.Popen(["sleep", "60"], start_new_session=True)
        self.spawned.append(p)
        return p

    def test_kills_an_escaped_firefox_and_deletes_its_profile_only(self):
        port, other_port = 61571, 61581
        escapee, profile = self.fake_firefox(port)
        bystander, other_profile = self.fake_firefox(other_port)
        self.assertEqual({pid for pid, _ in lct.running(port)}, {escapee.pid})
        web_ext = self.web_ext()

        lct.teardown(web_ext, port)

        self.assertIsNotNone(web_ext.poll())
        self.assertIsNotNone(escapee.wait(timeout=5))
        self.assertFalse(profile.exists(), "the escapee's temp profile is deleted")
        self.assertIsNone(bystander.poll(), "another run's Firefox is left alone")
        self.assertTrue(other_profile.exists(), "and so is its profile")
        self.assertEqual(lct.running(port), [])

    def test_says_when_a_policy_installed_the_release_in_the_profile(self):
        self.fake_firefox(61611)
        self.assertFalse(lct.teardown(self.web_ext(), 61611))
        _, profile = self.fake_firefox(61621)
        (profile / "extensions").mkdir()
        (profile / "extensions" / f"{lct.GUID}.xpi").write_bytes(b"")
        self.assertTrue(lct.teardown(self.web_ext(), 61621))
        self.assertFalse(profile.exists(), "looked at before the profile was deleted")

    def test_nothing_left_to_kill_is_fine(self):
        web_ext = self.web_ext()
        lct.teardown(web_ext, 61591)
        self.assertIsNotNone(web_ext.poll())

    def test_a_firefox_that_ignores_sigterm_gets_sigkill(self):
        port = 61601
        profile = Path(tempfile.mkdtemp(prefix=lct.PROFILE_PREFIX))
        self.dirs.append(profile)
        p = subprocess.Popen([str(self.bin_dir / "firefox"), "-c", "trap '' TERM; read x", "-profile", f"{profile}/", "--url", f"http://127.0.0.1:{port}/"],
                             stdin=subprocess.PIPE, start_new_session=True)
        self.spawned.append(p)
        for _ in range(40):
            if lct.running(port):
                break
            time.sleep(0.1)
        old = lct.TERM_GRACE, lct.KILL_GRACE
        lct.TERM_GRACE, lct.KILL_GRACE = 1.0, 3.0
        try:
            lct.teardown(self.web_ext(), port)
        finally:
            lct.TERM_GRACE, lct.KILL_GRACE = old
        self.assertIsNotNone(p.wait(timeout=5))
        self.assertFalse(profile.exists())


if __name__ == "__main__":
    unittest.main()
