"""Tear down the throwaway Firefox of a live check, even one that escaped its process group, and keep
the released MyEyes! out of it.

web-ext starts Firefox as `firefox ... -profile <tmp>/firefox-profileXXXX/ --url http://127.0.0.1:<port>/`
(`<port>` is the check's own server) and never deletes that profile, so every run used to leave about
80 MB behind. A plain `killpg` of web-ext does not reach a Firefox that relaunched itself (an update
restart did: one ran 36 hours); it keeps the argv, so it is found by that exact `--url` and killed.

The profile is read from the argv BEFORE the kill (a dead process has none) and deleted AFTER the last
Firefox is gone (a live one keeps writing into it). Only a `firefox-profile*` directory under the
temp dir is ever deleted, and only one a matching Firefox was running on.

A machine policy may force-install the released MyEyes! into every profile, throwaway ones included
(adr/0004). Its content scripts then run before web-ext has added the build under test, so a check of a
build passes NO_RELEASE_PREF to web-ext, and fails when teardown() still finds the release.

Used by the live checks that start web-ext, and before_after.py. Standard library only.
"""
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

TERM_GRACE = 5.0  # seconds a Firefox gets to exit on SIGTERM before SIGKILL
KILL_GRACE = 3.0
PROFILE_PREFIX = "firefox-profile"  # what web-ext names the temp profile it creates
GUID = "myeyes@pointtonull.github.io"
# the hosts a policy install downloads MyEyes! from: a Firefox that cannot reach them gets none
NO_RELEASE_PREF = "--pref=network.dns.localDomains=www.pointtonull.dev,addons.mozilla.org"
RELEASE_FOUND = ("the released MyEyes! was installed in the throwaway profile (a machine policy, adr/0004), so this run "
                 "did not test the build alone; see NO_RELEASE_PREF in tools/live_check_teardown.py")


def parse_ps(ps_output: str, port: int) -> list[tuple[int, str | None]]:
    """The (pid, profile dir or None) of every Firefox in `ps -o pid=,command=` output that was started
    with this run's `--url http://127.0.0.1:<port>/`. The whole URL, trailing slash included, so port 6146
    never matches 61461 and another run (or a `-start-debugger-server` port) never matches either."""
    url = re.compile(rf"\s--url\s+http://127\.0\.0\.1:{int(port)}/(\s|$)")
    profile = re.compile(r"\s--?profile\s+(\S+)")
    found = []
    for line in ps_output.splitlines():
        line = line.strip()
        pid, _, command = line.partition(" ")
        if not pid.isdigit() or not command:
            continue
        if "firefox" not in command.split(None, 1)[0].lower() or not url.search(command):
            continue
        match = profile.search(command)
        found.append((int(pid), match.group(1) if match else None))
    return found


def running(port: int) -> list[tuple[int, str | None]]:
    """The live Firefoxes of this run (see parse_ps), from `ps`."""
    out = subprocess.run(["ps", "-axww", "-o", "pid=,command="], capture_output=True, text=True).stdout
    return parse_ps(out, port)


def is_temp_profile(path: str) -> bool:
    """Whether `path` is a web-ext temp profile: named firefox-profile*, inside the temp dir."""
    p = Path(path).resolve()
    return p.name.startswith(PROFILE_PREFIX) and Path(tempfile.gettempdir()).resolve() in p.parents


def _signal(pid: int, sig: int) -> None:
    try:
        os.kill(pid, sig)
    except (ProcessLookupError, PermissionError):
        pass


def _killpg(pid: int, sig: int) -> None:
    try:
        os.killpg(pid, sig)
    except (ProcessLookupError, PermissionError):
        pass


def teardown(proc: subprocess.Popen, port: int) -> bool:
    """Stop the web-ext run `proc` (started with start_new_session=True) and every Firefox that has
    `--url http://127.0.0.1:<port>/`, then delete the temp profiles those Firefoxes ran on. True when
    one of them had the released MyEyes! installed (a temporary add-on leaves no file in the profile)."""
    profiles = {p for _, p in running(port) if p}  # before the kill: afterwards the argv is gone
    # its own process group, so one signal takes down web-ext and the Firefox it started
    _killpg(proc.pid, signal.SIGTERM)
    start = time.monotonic()
    termed = set()
    while True:
        found = running(port)  # also finds a relaunched Firefox that left the group
        profiles.update(p for _, p in found if p)
        if not found:
            break
        elapsed = time.monotonic() - start
        if elapsed > TERM_GRACE + KILL_GRACE:
            print(f"live check teardown: Firefox {[pid for pid, _ in found]} survived SIGKILL", file=sys.stderr)
            break
        for pid, _ in found:
            if elapsed > TERM_GRACE:
                _signal(pid, signal.SIGKILL)
            elif pid not in termed:
                _signal(pid, signal.SIGTERM)
                termed.add(pid)
        if elapsed > TERM_GRACE:
            _killpg(proc.pid, signal.SIGKILL)
        time.sleep(0.25)
    try:
        proc.wait(timeout=TERM_GRACE)
    except subprocess.TimeoutExpired:
        _killpg(proc.pid, signal.SIGKILL)
        proc.wait()
    released = False
    for path in profiles:
        if is_temp_profile(path):
            released = released or (Path(path) / "extensions" / f"{GUID}.xpi").exists()
            shutil.rmtree(path, ignore_errors=True)
    return released
