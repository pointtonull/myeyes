# 0004. Always on in Firefox for macOS: a system policy that force-installs MyEyes!

Status: accepted (2026-12-11); applied 2026-12-13 on Carlos's Mac (Firefox 162.0, restarted once)

## Context

MyEyes! exists so that a photophobic user never meets a white page. A normal install can be
disabled or removed by a misclick, is missing from every profile created later, and on
2026-12-02 was simply absent from the main Firefox (every page white). `tools/firefox_policy.py`
solves this on Linux with `/etc/firefox/policies/policies.json`; macOS needs another transport.

## Decision

Set a Firefox enterprise policy in the **system** preferences domain, with `sudo defaults write`:

```sh
sudo defaults write /Library/Preferences/org.mozilla.firefox EnterprisePoliciesEnabled -bool TRUE
sudo defaults write /Library/Preferences/org.mozilla.firefox ExtensionSettings \
  '<dict><key>myeyes@pointtonull.github.io</key><dict>
     <key>installation_mode</key><string>force_installed</string>
     <key>update_url</key><string>https://www.pointtonull.dev/myeyes/updates.json</string>
     <key>private_browsing</key><true/>
   </dict></dict>'
```

Then quit Firefox completely and start it again (policies are read at startup). Check
`about:policies` (ExtensionSettings listed) and `about:addons` (Disable and Remove greyed out).

To take it out (add-on stays installed, but as an ordinary removable one):

```sh
sudo defaults delete /Library/Preferences/org.mozilla.firefox ExtensionSettings
sudo defaults delete /Library/Preferences/org.mozilla.firefox EnterprisePoliciesEnabled
```

Why these choices:

- **`force_installed`**, not `normal_installed`: the first locks both Disable and Remove, the
  second only Remove (Firefox disallows `uninstall-extension:<id>` for both and
  `disable-extension:<id>` for `force_installed` only).
- **`update_url`, not a pinned `install_url`**: when the add-on is missing (a new profile),
  Firefox reads the update manifest and installs the newest compatible version in it, so the
  policy never goes stale. When it is already installed, nothing is downloaded and the lock is
  still applied. A pinned `install_url` is fetched again at every start once the add-on has
  updated itself (its source URL no longer equals the policy's), and rots.
- **`/Library/Preferences` (system scope)**, not `~/Library/Preferences`: Firefox 162 also reads
  the user's own plist, but at lower rank, and the user can delete it without `sudo`, so it locks
  nothing. A configuration profile (`.mobileconfig`) has the same effect with more clicks.
- **Not `distribution/policies.json` inside `Firefox.app`**: editing the bundle breaks its code
  signature seal, and a reinstall or an update that replaces the bundle can drop the file.
- **`private_browsing`: true** switches the add-on on in private windows, where white pages hurt
  just the same.
- `defaults write` with an XML fragment keeps real booleans (`<true/>`); the old-style
  `{ private_browsing = 1; }` would write an integer, which the policy schema (boolean) rejects.
  The write replaces the whole `ExtensionSettings` dict; there is no other entry today (the
  domain did not exist on 2026-12-11).

## Consequences

- MyEyes! is in every profile, new ones included, and survives Firefox upgrades (the plist is
  outside the bundle).
- It updates from `docs/updates.json`, not from AMO: Firefox asks the policy's `update_url` in
  place of AMO (Evidence, 2026-12-16). **Every release needs an entry there**, added once AMO shows
  the version `public` (`tools/amo_submit.py`); until then "Check for Updates" says "No updates
  found".
- Getting rid of it needs `sudo` and a restart. A MyEyes! bug cannot be sidestepped by disabling
  it; the per-site and global switches in its popup still work.
- Firefox will say it is managed (`about:policies`); expected, harmless, untested wording.
- A new profile needs the network once, to download the add-on at its first start.
- Dev builds: the policy has no `*` entry, so `installTemporaryAddon` stays allowed, and
  `mayInstallAddon` is true for an id with its own entry. The policy removes only the UI
  permissions (`PERM_CAN_UNINSTALL`, `PERM_CAN_DISABLE`), not `PERM_API_CAN_UNINSTALL`, so
  load/unload of a temporary add-on with the same id still works: **tested 2026-12-13** (Evidence).
- The system plist is keyed by bundle id, so it should also reach any other Firefox copy with
  `org.mozilla.firefox` on this Mac (throwaway test copies with fresh profiles, e.g. the
  `/private/tmp/myeyes-flash` one): they force-install MyEyes! at first start. Verified 2026-12-21
  with `web-ext run`: the release was installed in every throwaway profile (8 of 8), and its
  `fallback.js` ran on the first page load, before the build under test was added. A live check
  therefore blocks the download hosts and fails if the release shows up anyway
  (`tools/live_check_teardown.py`).
- Chrome/Chromium on macOS are not covered (`ExtensionInstallForcelist` needs a CRX update
  server; this release is a Firefox-signed `.xpi`).

## Revisit when

- The AMO listed add-on is live: switch to `install_url`
  `https://addons.mozilla.org/firefox/downloads/latest/<slug>/latest.xpi` (AMO-hosted updates
  replace `docs/updates.json`). The add-on has been listed since 0.1.3 and the switch is not
  made: while the plist keeps `update_url`, each release adds its `docs/updates.json` entry.
- Another macOS user wants this: add a `macos` mode to `tools/firefox_policy.py` (it would also
  stop pinning `install_url` on Linux) and a README section.
- Temporary add-on load/unload breaks under the lock: drop the lock for development
  (`sudo defaults delete ... ExtensionSettings`) or find which permission blocks it.

## Evidence

- Firefox source, tag `FIREFOX_162_0_RELEASE` (the installed 162.0): in
  `browser/components/enterprisepolicies/Policies.sys.mjs`, the `ExtensionSettings` handler
  disallows `uninstall-extension:<id>` for both install modes and `disable-extension:<id>` for
  `force_installed`, whether or not the add-on is already installed; this handler uses `update_url`
  only when it is not installed (`installAddonFromUpdateURL`, newest compatible version, needs an
  https link or a hash, which `docs/updates.json` has). `toolkit/components/enterprisepolicies/
  macOSPoliciesParser.sys.mjs` reads `managed` (configuration profiles), `system`
  (`/Library/Preferences`) and `user`, merges `system` + `managed` as the policies, and needs
  `EnterprisePoliciesEnabled` to be boolean true. `Extension.sys.mjs` turns `private_browsing`
  into the private-window permission. The schema lists `update_url` and `private_browsing`.
  `XPIDatabase.sys.mjs` (`main`) `permissions()` removes the UI permissions only.
- Run 2026-12-11 on a copy of `/Applications/Firefox.app` (162.0) in a scratch directory, never
  the real browser: a `distribution/policies.json` with the same `ExtensionSettings` content and
  `python3 tools/firefox_policy.py verify --firefox <copy>/Contents/MacOS/firefox` on a throwaway
  profile: "OK: MyEyes! 0.1.2 is installed and active in a fresh profile" (the newest version in
  the live update manifest).
- Run 2026-12-11: the two `defaults write` lines against a temporary plist file, then
  `plutil -lint` (OK) and `plutil -convert json`: `EnterprisePoliciesEnabled: true`,
  `ExtensionSettings` with the three keys, `private_browsing` a real `true`.
- Applied 2026-12-13 on the real Firefox 162.0 (the two `sudo defaults write` lines above, verbatim;
  `sudo -n` worked): `/Library/Preferences/org.mozilla.firefox.plist` is root:wheel 0644, `plutil -lint`
  OK, `plutil -convert json` shows real booleans. Firefox was quit with
  `osascript -e 'tell application "/Applications/Firefox.app" to quit'` (by path: `tell application id
  "org.mozilla.firefox"` answered "Application isn't running (-600)" while it was), waited until no
  `Firefox.app/Contents/MacOS` process was left, and started again with `open -a`; `browser.startup.page=3`
  brought back the 16 tabs (`foxmcp.unsaved_input` had been clean).
- `about:policies` after the restart: **Active** lists `ExtensionSettings` -> `myeyes@pointtonull.github.io`
  with `update_url` = the live manifest URL, `private_browsing` = `true`, `installation_mode` =
  `"force_installed"`. The page has only the Active and Documentation tabs (no Errors tab, which Firefox
  shows only when a policy fails to parse), so the plist transport and the booleans parsed.
- The lock, read in `about:addons` (accessibility tree plus region-only screenshots): the MyEyes! card's
  More Options menu has a disabled **Can't Be Removed** item with a "Why?" link; its card header and detail
  view have **no on/off switch**, where an ordinary add-on has one (Disable locked); the card carries
  "Allowed in private windows". `extensions.json` still shows 0.1.2 `active`, `app-profile`, nothing
  downloaded (it was installed already).
- **Dev-build load/unload under the lock works** (2026-12-13, existing `build/debug/firefox`, no rebuild,
  both from `extensions/myeyes`): `foxmcp.load_temp_addon load` -> exit 0, "loaded: the temporary add-on
  runs from .../build/debug/firefox/" and a probe page themed by the DEBUG build (`data-myeyes-debug`
  set), 42 s; `unload` -> exit 0, "removed the temporary copy", the probe page themed without the debug
  marker (the installed release took over), 31 s. Afterwards `extensions.json` still shows 0.1.2 `active`,
  `app-profile`, the plist is unchanged and only his two windows are open. So a force-installed add-on
  does not block `installTemporaryAddon` or its removal from about:debugging.
  Earlier the same day three runs died before loading anything (no keyboard focus in the new window; a
  click on "Load Temporary Add-on..." refused as covered by another window; a 15-minute wait for 60 s of
  idle time that never came) because he was using the Mac: the loader needs about 25 s of uncontested
  focus, not a policy effect.
- **The policy's `update_url` also serves updates** (2026-12-16, the 0.1.5 release): "Check for
  Updates" said "No updates found" while AMO's version check already offered 0.1.5; once the 0.1.5
  entry of `docs/updates.json` (PR #19) was live, the forced update installed it (AMO's sha256). In
  the installed 162.0, `modules/addons/XPIInstall.sys.mjs` (`UpdateChecker`) takes
  `Services.policies?.getExtensionSettings(id)?.update_url?.href || addon.updateURL`, and asks AMO
  (`extensions.update.url` or `extensions.update.background.url`) only when both are empty. A comment
  there names bug 2032469 as able to change this.
