"""Start and stop a throwaway Chromium for a live check: flags only, no DevTools protocol.

Carlos's rule is no headless Chrome, no `--remote-debugging-*`, no Playwright/Selenium (`~/CLAUDE.md`,
"Browser control"); he allowed this one way for the MyEyes! Chrome port (2026-12-19): a visible Chromium
on a throwaway profile, the extension loaded with `--load-extension`, the window placed off every
screen, loopback pages only. Nothing drives the browser. Each test page reports what it sees to the
check's own local server (auto_live_check.py), and anything the extension logs goes to `--log-file`.

DOES NOT HOLD (probe, 2026-12-19): `--window-position=-6000,-6000` is ignored on this Mac, Chromium 138's
window came up at 0,0 on screen. auto_live_check.py's `--probe` (a black page that reports its own
screenX/screenY) caught it and no case ran, so no white page was shown. Do not run the cases until
another way to keep the window off the display is agreed.

The browser is started with `open -g -n -a` so it does not take focus or join a running Chromium. It
is found again by its unique `--user-data-dir`, which is also what teardown deletes (a profile named
`chromium-profile*` inside the temp dir, nothing else). Standard library only.
"""
import os
import re
import shutil
import signal
import subprocess
import tempfile
import time
from pathlib import Path

APP = Path("/Applications/Chromium.app")
PROFILE_PREFIX = "chromium-profile"
TERM_GRACE = 5.0  # seconds a Chromium gets on SIGTERM before SIGKILL
KILL_GRACE = 3.0
# Far outside any display, so a white test page is never painted where Carlos looks. The page itself
# checks `screenX` before a run (auto_live_check.py `--probe`): macOS may pull a window back on screen.
OFFSCREEN_POSITION = "-6000,-6000"

FORBIDDEN_FLAGS = ("--headless", "--remote-debugging", "--remote-allow-origins", "--enable-automation")


def build_args(profile: Path, extension_dir: Path, url: str, log_file: Path, dark_scheme: bool) -> list[str]:
    """The argv after the binary. `dark_scheme` asks for `prefers-color-scheme: dark` for the pages (as
    on Carlos's Mac, where fallback.js needs it); without it Chromium follows the system's appearance."""
    args = [
        f"--user-data-dir={profile}",
        f"--load-extension={extension_dir.resolve()}",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-default-apps",
        "--disable-sync",
        "--disable-component-update",
        "--disable-search-engine-choice-screen",
        "--use-mock-keychain",  # no "Chromium Safe Storage" keychain prompt on his Mac
        "--password-store=basic",
        f"--window-position={OFFSCREEN_POSITION}",
        "--window-size=900,700",
        # an off-screen window counts as hidden: keep it painting and its timers running, as a visible one
        "--disable-features=CalculateNativeWinOcclusion",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
        "--enable-logging",
        f"--log-file={log_file}",
        "--v=0",
        url,
    ]
    if dark_scheme:
        # NOT `--blink-settings=preferredColorScheme=1`: the 2026-12-19 probe passed it and the page still
        # saw `prefers-color-scheme: light`. snap-free's chrome_trial.mjs uses this one; the first run's
        # probe reports `prefersDark`, which is what shows whether it took
        args.insert(-1, "--force-dark-mode")
    assert not [a for a in args if a.startswith(FORBIDDEN_FLAGS)], "a flag Carlos's browser rule bans"
    return args


def launch(args: list[str]) -> None:
    """Open a new Chromium instance in the background (no focus change)."""
    subprocess.run(["open", "-g", "-n", "-a", str(APP), "--args", *args], check=True)


def new_profile() -> Path:
    return Path(tempfile.mkdtemp(prefix=PROFILE_PREFIX + "-"))


def is_temp_profile(path: str | Path) -> bool:
    """Whether `path` is a profile made by new_profile(): named chromium-profile*, inside the temp dir."""
    p = Path(path).resolve()
    return p.name.startswith(PROFILE_PREFIX) and Path(tempfile.gettempdir()).resolve() in p.parents


def parse_ps(ps_output: str, profile: str | Path) -> list[int]:
    """The pids in `ps -o pid=,command=` output whose argv names this exact profile directory (as
    `--user-data-dir=<profile>` or inside it, like the crash handler's `--database=<profile>/Crashpad`).
    The path must end there, so profile-ab never matches profile-abc."""
    pattern = re.compile(rf"(?:=|\s){re.escape(str(profile))}(?:/|\s|$)")
    found = []
    for line in ps_output.splitlines():
        pid, _, command = line.strip().partition(" ")
        if pid.isdigit() and command and pattern.search(command):
            found.append(int(pid))
    return found


def running(profile: str | Path) -> list[int]:
    out = subprocess.run(["ps", "-axww", "-o", "pid=,command="], capture_output=True, text=True).stdout
    return parse_ps(out, profile)


def _signal(pid: int, sig: int) -> None:
    try:
        os.kill(pid, sig)
    except (ProcessLookupError, PermissionError):
        pass


def teardown(profile: Path) -> None:
    """Quit the Chromium that runs on `profile`, then delete the profile."""
    start = time.monotonic()
    termed = False
    while True:
        pids = running(profile)
        if not pids:
            break
        elapsed = time.monotonic() - start
        if elapsed > TERM_GRACE + KILL_GRACE:
            print(f"chromium teardown: {pids} survived SIGKILL")
            break
        if elapsed > TERM_GRACE:
            for pid in pids:
                _signal(pid, signal.SIGKILL)
        elif not termed:
            for pid in pids:
                _signal(pid, signal.SIGTERM)
            termed = True
        time.sleep(0.25)
    if is_temp_profile(profile):
        shutil.rmtree(profile, ignore_errors=True)
