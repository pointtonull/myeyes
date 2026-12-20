"""Start and stop a throwaway headless Chromium for a live check: flags only, no DevTools protocol.

Carlos's rule is no headless Chrome, no `--remote-debugging-*`, no Playwright/Selenium (`~/CLAUDE.md`,
"Browser control"). For the MyEyes! Chrome port he allowed ONE way, on 2026-12-19, as a one-run waiver
for that task: Chromium 138 (`/Applications/Chromium.app`) with `--headless=new` on a throwaway profile,
the extension loaded with `--load-extension`, loopback pages only (enforced: see LOOPBACK_ONLY_FLAGS;
`build_args` refuses any other start URL), no Google Chrome, none of his
profiles. Nothing drives the browser: each test page reports what it sees to the check's own local
server (auto_live_check.py), and anything the extension logs goes to `--log-file`. Headless means no
window at all: he chose it after a visible Chromium ignored `--window-position=-6000,-6000` and came up
at 0,0 on his screen (probe, same day). Any other use needs his yes again.

The browser binary is run directly, in its own process group, and found again by its unique
`--user-data-dir`, which is also what teardown deletes (a profile named `chromium-profile*` inside the
temp dir, nothing else). Standard library only.
"""
import json
import os
import re
import shutil
import signal
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

APP = Path("/Applications/Chromium.app")
BINARY = APP / "Contents/MacOS/Chromium"
PROFILE_PREFIX = "chromium-profile"
# what the check's pages must see, as in headless Firefox: `slow` and `lazy` sit at the detector's threshold
VIEWPORT = (1366, 683)
# what headless Chromium 138 takes off the window's height with these flags: 822 asked gave 630, 875 gave 683
# (both 2026-12-20). It was 139 before LOOPBACK_ONLY_FLAGS; the other 53 are probably the warning bar Chromium shows for
# `--host-resolver-rules` (bad_flags_prompt.cc). Change the flags and this may change: the check says so
HEADLESS_UI_HEIGHT = 192
TERM_GRACE = 5.0  # seconds a Chromium gets on SIGTERM before SIGKILL
KILL_GRACE = 3.0

# `--headless=new` is the one waived flag (see the docstring); nothing that opens a debugging channel
FORBIDDEN_FLAGS = ("--remote-debugging", "--remote-allow-origins", "--enable-automation")

# The browser may reach loopback only: the release build opens its help page on github.com on every fresh
# profile. Two layers, both read in Chromium's source at tag 138.0.7153.0 and not yet seen in a live run:
# every request that is not loopback goes to a proxy nobody runs (loopback is sent directly, the implicit
# bypass rules of net/docs/proxy.md), and every other host name resolved here fails (`^NOTFOUND`, as in
# net/dns/mapped_host_resolver_unittest.cc; `localhost` is the second origin of the `warm` case).
LOOPBACK_HOSTS = ("127.0.0.1", "localhost")
LOOPBACK_ONLY_FLAGS = (
    "--proxy-server=http://127.0.0.1:9",
    "--host-resolver-rules=MAP * ^NOTFOUND,EXCLUDE localhost,EXCLUDE 127.0.0.1",
)


def build_args(profile: Path, extension_dir: Path, url: str, log_file: Path, dark_scheme: bool) -> list[str]:
    """The argv after the binary. `dark_scheme` asks for `prefers-color-scheme: dark` for the pages (as
    on Carlos's Mac, where fallback.js needs it); without it Chromium follows the system's appearance."""
    if urlsplit(url).hostname not in LOOPBACK_HOSTS:
        raise ValueError(f"not a loopback page: {url}")
    args = [
        "--headless=new",
        f"--user-data-dir={profile}",
        f"--load-extension={extension_dir.resolve()}",
        *LOOPBACK_ONLY_FLAGS,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-default-apps",
        "--disable-sync",
        "--disable-component-update",
        "--disable-search-engine-choice-screen",
        "--use-mock-keychain",  # no "Chromium Safe Storage" keychain prompt on his Mac
        "--password-store=basic",
        f"--window-size={VIEWPORT[0]},{VIEWPORT[1] + HEADLESS_UI_HEIGHT}",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
        "--enable-logging",
        f"--log-file={log_file}",
        "--v=0",
        url,
    ]
    if dark_scheme:
        # Both ways, since either may be ignored: with a visible Chromium on this Mac the first alone
        # (`--blink-settings=preferredColorScheme=1`) left the page at `prefers-color-scheme: light`, and
        # the second (snap-free's chrome_trial.mjs uses it) was never tried here. Every report carries
        # `prefersDark`, and auto_live_check.py calls a dark-scheme case INVALID when it came out light.
        args.insert(-1, "--force-dark-mode")
        args.insert(-1, "--blink-settings=preferredColorScheme=1")
    assert not [a for a in args if a.startswith(FORBIDDEN_FLAGS)], "a flag Carlos's browser rule bans"
    return args


def launch(args: list[str]) -> subprocess.Popen:
    """Run Chromium in its own process group with its output discarded (it logs to `--log-file`)."""
    return subprocess.Popen([str(BINARY), *args], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, start_new_session=True)


def new_profile() -> Path:
    return Path(tempfile.mkdtemp(prefix=PROFILE_PREFIX + "-"))


def seed_dark_scheme(profile: Path) -> Path:
    """Write the profile's Preferences with Chromium's own "browser colour scheme: dark" setting
    (`browser.theme.color_scheme2`, 0 system / 1 light / 2 dark), which decides `prefers-color-scheme` for
    pages. A file in the throwaway profile, not a flag and not a protocol. The first headless run showed
    that `--force-dark-mode` and `--blink-settings=preferredColorScheme=1` leave pages at light."""
    prefs = profile / "Default" / "Preferences"
    prefs.parent.mkdir(parents=True, exist_ok=True)
    prefs.write_text(json.dumps({"browser": {"theme": {"color_scheme2": 2}}}))
    return prefs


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


def _signal_group(proc: subprocess.Popen | None, sig: int) -> None:
    """Signal the process group that launch() made (its own session, so only this Chromium's tree)."""
    if proc is None:
        return
    try:
        os.killpg(proc.pid, sig)
    except (ProcessLookupError, PermissionError):
        pass


def teardown(profile: Path, proc: subprocess.Popen | None = None) -> None:
    """Quit the Chromium that runs on `profile` (and the process group `launch()` made, when `proc` is
    given), reap it, then delete the profile."""
    start = time.monotonic()
    termed = False
    while True:
        if proc is not None:
            proc.poll()  # reaps it once it has exited, so it is not left as a zombie
        pids = running(profile)
        if not pids:
            break
        elapsed = time.monotonic() - start
        if elapsed > TERM_GRACE + KILL_GRACE:
            print(f"chromium teardown: {pids} survived SIGKILL")
            break
        if elapsed > TERM_GRACE:
            _signal_group(proc, signal.SIGKILL)
            for pid in pids:
                _signal(pid, signal.SIGKILL)
        elif not termed:
            _signal_group(proc, signal.SIGTERM)
            for pid in pids:
                _signal(pid, signal.SIGTERM)
            termed = True
        time.sleep(0.25)
    if is_temp_profile(profile):
        shutil.rmtree(profile, ignore_errors=True)
