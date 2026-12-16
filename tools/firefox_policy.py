#!/usr/bin/env python3
"""Keep MyEyes! installed in Firefox (Linux) with a Firefox enterprise policy.

A signed MyEyes! installed through a policy is in every profile, including the ones you create
later, survives Firefox upgrades and cannot be disabled or removed by accident
(`force_installed`). It updates itself like any add-on of addons.mozilla.org: the policy this tool
writes pins the listed file as `install_url` and sets no `update_url`, and since 0.1.3 the manifest
has none either, so Firefox gets later versions from AMO. The policy also switches the add-on on in
private windows. Python standard library only.

Every release still needs its entry in docs/updates.json on the project site. `install` takes the
file to write from there, the 0.1.1 and 0.1.2 installs name it as `update_url` in their manifest,
and a policy that sets `update_url` to it (the macOS one, adr/0004) makes Firefox ask it instead of
AMO: with no entry, "Check for Updates" says "No updates found" although AMO has the new version.

    sudo python3 tools/firefox_policy.py install     # write the policy (newest signed release)
    python3 tools/firefox_policy.py verify           # prove it: throwaway headless Firefox
    sudo python3 tools/firefox_policy.py uninstall   # take the entry out again

`install --dark-scheme` also sets `layout.css.prefers-color-scheme.content-override` to 0 through the
`Preferences` policy, so every page sees `prefers-color-scheme: dark` whatever the desktop theme is.
Pages that ship a dark variant or declare `color-scheme: light dark` then paint dark from their very
first frame, before MyEyes! runs. It is a default (about:config can still change it), and `uninstall`
removes it again. It does not darken a page that has no dark variant: Firefox paints those on a white
canvas until the add-on's sheet lands, and no allowed pref changes that without forcing every page's
colours (adr/0006).

`install` merges into an existing policies.json (other policies stay untouched; the first
change keeps a `.bak` copy) and takes the newest release from the update manifest, or the
`--xpi-url` you give. The default file is /etc/firefox/policies/policies.json, the system-wide
place Mozilla documents. Distributions may read another one (Debian's firefox-esr, a tarball
in /opt): `verify` is the judge, and `--policies-file` writes to the place that works (for a
tarball: <firefox dir>/distribution/policies.json). The Flatpak build cannot read /etc at all.
Needs Firefox 140 or newer (the add-on's own minimum).

`verify` starts a headless Firefox on a temporary profile (never yours) and waits until the
add-on shows up active in that profile's extensions.json. It needs network, because Firefox
downloads the add-on from the policy's `install_url`. When it ends, it stops every Firefox running on
that profile (found by its `--profile` argument, so a Firefox that relaunched itself after an update
and left the process group is stopped too) before it deletes the profile.
"""
import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request

ADDON_ID = "myeyes@pointtonull.github.io"
# The update manifest: every release needs an entry in it. `install` reads the newest one (it links
# the file on addons.mozilla.org) but writes no `update_url`, so its installs update from AMO.
# Firefox asks this URL instead of AMO where a policy (adr/0004) or a 0.1.1 or 0.1.2 manifest names
# it as `update_url`.
UPDATES_URL = "https://www.pointtonull.dev/myeyes/updates.json"
POLICIES_FILE = "/etc/firefox/policies/policies.json"
OTHER_POLICIES_FILES = (
    "/etc/firefox-esr/policies/policies.json",
    "/usr/lib/firefox-esr/distribution/policies.json",
    "/usr/lib/firefox/distribution/policies.json",
    "/opt/firefox/distribution/policies.json",
)
MODES = ("force_installed", "normal_installed")
# "Preferences" only takes prefs under the prefixes in Policies.sys.mjs (browser., layout., ui., ... but not
# nglayout.). "default" status: about:config still wins; "Type" keeps the 0 an integer (a bare 0 or 1 can be
# stored as a boolean).
SCHEME_PREF = "layout.css.prefers-color-scheme.content-override"
SCHEME_VALUE = {"Value": 0, "Status": "default", "Type": "number"}
TERM_GRACE = 10.0  # seconds a Firefox gets to exit on SIGTERM before SIGKILL
KILL_GRACE = 5.0  # seconds more for SIGKILL to take effect before giving up


def newest_release(manifest):
    """(version, update_link) of the highest version listed for the add-on in an update manifest."""
    updates = manifest["addons"][ADDON_ID]["updates"]
    best = max(updates, key=lambda u: tuple(int(p) for p in u["version"].split(".")))
    return best["version"], best["update_link"]


def with_entry(policy, install_url, mode="force_installed"):
    """A copy of `policy` (parsed policies.json) with the MyEyes! entry set; the rest is kept."""
    out = json.loads(json.dumps(policy))
    settings = out.setdefault("policies", {}).setdefault("ExtensionSettings", {})
    settings[ADDON_ID] = {
        "installation_mode": mode,
        "install_url": install_url,
        "private_browsing": True,
    }
    return out


def without_entry(policy):
    """A copy of `policy` without the MyEyes! entry; empty ExtensionSettings/policies go too."""
    out = json.loads(json.dumps(policy))
    policies = out.get("policies", {})
    settings = policies.get("ExtensionSettings", {})
    settings.pop(ADDON_ID, None)
    if not settings:
        policies.pop("ExtensionSettings", None)
    if not policies:
        out.pop("policies", None)
    return out


def with_dark_scheme(policy):
    """A copy of `policy` with the content colour scheme preference set to dark; the rest is kept."""
    out = json.loads(json.dumps(policy))
    out.setdefault("policies", {}).setdefault("Preferences", {})[SCHEME_PREF] = dict(SCHEME_VALUE)
    return out


def without_dark_scheme(policy):
    """A copy of `policy` without the entry `with_dark_scheme` writes (a different value of the same
    preference is somebody else's and stays); empty Preferences/policies go too."""
    out = json.loads(json.dumps(policy))
    policies = out.get("policies", {})
    prefs = policies.get("Preferences", {})
    if prefs.get(SCHEME_PREF) == SCHEME_VALUE:
        del prefs[SCHEME_PREF]
    if not prefs:
        policies.pop("Preferences", None)
    if not policies:
        out.pop("policies", None)
    return out


def read_policy(path):
    if not os.path.exists(path):
        return {}
    with open(path) as handle:
        return json.load(handle)


def write_policy(path, policy):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path) and not os.path.exists(path + ".bak"):
        shutil.copy2(path, path + ".bak")
    with open(path, "w") as handle:
        json.dump(policy, handle, indent=2)
        handle.write("\n")
    os.chmod(path, 0o644)


def find_installed(extensions_json):
    """The MyEyes! record of a profile's extensions.json, or None."""
    for addon in extensions_json.get("addons", []):
        if addon.get("id") == ADDON_ID:
            return addon
    return None


def default_firefox():
    for name in ("firefox-esr", "firefox"):
        path = shutil.which(name)
        if path:
            return path
    return None


def parse_ps(ps_output, profile):
    """The pids of every Firefox in `ps -o pid=,command=` output that runs on exactly this profile
    directory (`--profile <dir>` or `-profile <dir>`, trailing slash optional, so /tmp/p never matches
    /tmp/p2). Only a command whose program name has "firefox" in it counts: a shell or a Claude session
    that merely quotes the argument is left alone."""
    arg = re.compile(rf"\s--?profile\s+{re.escape(profile.rstrip('/'))}/?(\s|$)")
    pids = []
    for line in ps_output.splitlines():
        pid, _, command = line.strip().partition(" ")
        if not pid.isdigit() or not command:
            continue
        if "firefox" in command.split(None, 1)[0].lower() and arg.search(command):
            pids.append(int(pid))
    return pids


def running_on(profile):
    """The pids of the Firefoxes running on `profile` right now (see parse_ps), from `ps`."""
    out = subprocess.run(["ps", "-axww", "-o", "pid=,command="], capture_output=True, text=True).stdout
    return parse_ps(out, profile)


def _signal(send, pid, sig):
    try:
        send(pid, sig)
    except (ProcessLookupError, PermissionError):
        pass


def stop_firefox(proc, profile):
    """Stop the Firefox that `verify` started (`proc`, started with start_new_session=True) and every
    other Firefox on `profile`, then delete `profile`.

    `proc.poll()` only says whether the process we started is alive. Firefox may relaunch itself (an
    update restart does): the new process keeps the argv but is not `proc` and may have left its process
    group, so it is found by `--profile` instead. The profile is deleted only after the last Firefox is
    gone (a live one keeps writing into it); when one survives SIGKILL the profile stays and is named."""
    if proc.poll() is None:  # None: still ours and unreaped, so its pid cannot belong to someone else
        _signal(os.killpg, proc.pid, signal.SIGTERM)
    start = time.monotonic()
    termed = set()
    while True:
        pids = running_on(profile)
        if not pids and proc.poll() is not None:
            break
        elapsed = time.monotonic() - start
        if elapsed > TERM_GRACE + KILL_GRACE:
            print(f"verify: Firefox {pids or [proc.pid]} survived SIGKILL; leaving {profile}", file=sys.stderr)
            return
        for pid in pids:
            if elapsed > TERM_GRACE:
                _signal(os.kill, pid, signal.SIGKILL)
            elif pid not in termed:
                _signal(os.kill, pid, signal.SIGTERM)
                termed.add(pid)
        if elapsed > TERM_GRACE and proc.poll() is None:
            _signal(os.killpg, proc.pid, signal.SIGKILL)
        time.sleep(0.25)
    shutil.rmtree(profile, ignore_errors=True)


def cmd_install(args):
    if args.xpi_url:
        version, url = "custom", args.xpi_url
    else:
        with urllib.request.urlopen(UPDATES_URL, timeout=30) as response:
            version, url = newest_release(json.load(response))
    policy = with_entry(read_policy(args.policies_file), url, args.mode)
    if args.dark_scheme:
        policy = with_dark_scheme(policy)
    text = json.dumps(policy, indent=2)
    if args.dry_run:
        print(f"would write {args.policies_file}:\n{text}")
        return 0
    try:
        write_policy(args.policies_file, policy)
    except PermissionError:
        sys.exit(f"cannot write {args.policies_file}: run it with sudo")
    print(f"MyEyes! {version} ({args.mode}) written to {args.policies_file}")
    if args.dark_scheme:
        print(f"{SCHEME_PREF} = 0 (every page sees prefers-color-scheme: dark)")
    others = [p for p in OTHER_POLICIES_FILES if os.path.exists(p) and p != args.policies_file]
    if others:
        print("note: more policy files exist; Firefox may read one of them instead:", *others)
    print("restart Firefox, then run `verify` (and look at about:policies)")
    return 0


def cmd_uninstall(args):
    if not os.path.exists(args.policies_file):
        print(f"{args.policies_file} does not exist: nothing to remove")
        return 0
    policy = without_dark_scheme(without_entry(read_policy(args.policies_file)))
    try:
        if policy:
            write_policy(args.policies_file, policy)
        else:
            os.remove(args.policies_file)
    except PermissionError:
        sys.exit(f"cannot write {args.policies_file}: run it with sudo")
    print(f"MyEyes! entry (and the dark colour scheme preference, if it was ours) removed from {args.policies_file}")
    return 0


def cmd_verify(args):
    firefox = args.firefox or default_firefox()
    if not firefox:
        sys.exit("no firefox-esr or firefox on PATH: pass --firefox /path/to/firefox")
    profile = tempfile.mkdtemp(prefix="myeyes-verify-")
    proc = subprocess.Popen(
        [firefox, "--headless", "--no-remote", "--profile", profile, "about:blank"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    found = None
    deadline = time.time() + args.timeout
    try:
        while time.time() < deadline and proc.poll() is None:
            try:
                with open(os.path.join(profile, "extensions.json")) as handle:
                    found = find_installed(json.load(handle))
            except (OSError, ValueError):
                found = None
            if found and found.get("active"):
                break
            time.sleep(1)
    finally:
        stop_firefox(proc, profile)
    if found and found.get("active"):
        print(f"OK: MyEyes! {found.get('version')} is installed and active in a fresh profile ({firefox})")
        return 0
    print(f"FAIL: MyEyes! did not show up active within {args.timeout}s in a fresh profile ({firefox})")
    print("check about:policies in Firefox; if ExtensionSettings is not listed, Firefox reads another")
    print("policy file: re-run `install --policies-file <firefox dir>/distribution/policies.json`")
    return 1


def main(argv=None):
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    install = sub.add_parser("install", help="write the policy entry (needs root)")
    install.add_argument("--xpi-url", help="signed .xpi to install (default: newest in the update manifest)")
    install.add_argument("--mode", choices=MODES, default="force_installed")
    install.add_argument("--dark-scheme", action="store_true",
                         help=f"also set {SCHEME_PREF}=0 (sites with a dark variant paint dark from the first frame)")
    install.add_argument("--dry-run", action="store_true", help="print the policy, write nothing")
    uninstall = sub.add_parser("uninstall", help="remove the policy entry (needs root)")
    verify = sub.add_parser("verify", help="start a throwaway headless Firefox and check the add-on installs")
    verify.add_argument("--firefox", help="Firefox binary (default: firefox-esr, then firefox)")
    verify.add_argument("--timeout", type=int, default=90)
    for p in (install, uninstall):
        p.add_argument("--policies-file", default=POLICIES_FILE)
    args = parser.parse_args(argv)
    return {"install": cmd_install, "uninstall": cmd_uninstall, "verify": cmd_verify}[args.command](args)


if __name__ == "__main__":
    sys.exit(main())
