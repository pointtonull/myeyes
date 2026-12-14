# 0006. Preferences policy: a dark colour scheme for content, and what no allowed pref can do about the white flash

Status: accepted (2026-12-13); the flash on pages without a dark variant is **not** solved

## Context

Between a navigation and the moment MyEyes!' content script puts its sheet on the page, Firefox
paints the document on its own default canvas, which is white. For a photophobic user that frame is
the one that hurts. The idea behind this ADR: the Firefox `Preferences` enterprise policy sets
prefs for every profile, so maybe it can make the blank page dark and set the colour scheme before
any extension code runs. First question: which prefs does it accept?

`Policies.sys.mjs`, `Preferences.onBeforeAddons` (the list below is the installed 162.0's; in
`FIREFOX_140_0_RELEASE`, the add-on's minimum, the prefixes this ADR uses, `browser.`, `layout.`,
`ui.`, `gfx.`, `widget.` and `extensions.`, are there too, and `nglayout.` is not; the rest of the 140
list was not compared): a pref is set only if its name starts with `accessibility.`,
`alerts.`, `app.update.`, `browser.`, `datareporting.policy.`, `devtools.`, `dom.`, `extensions.`,
`geo.`, `gfx.`, `intl.`, `layers.`, `layout.`, `media.`, `network.`, `pdfjs.`, `places.`, `pref.`,
`print.`, `sidebar.`, `signon.`, `spellchecker.`, `ui.`, `widget.` (and a few exact names). Anything
else is refused with "not allowed for stability reasons", and `security.*` only from a short list.
**`nglayout.` is not on it**, so `nglayout.initialpaint.delay` (delaying the first paint) cannot be
set this way.

## Decision

`tools/firefox_policy.py install --dark-scheme` also writes

```json
"Preferences": {"layout.css.prefers-color-scheme.content-override": {"Value": 0, "Status": "default", "Type": "number"}}
```

and `uninstall` removes that entry again (only when it is exactly this value). Why these choices:

- **`content-override` = 0** (dark) makes every page see `prefers-color-scheme: dark`, and a page
  that declares `color-scheme: light dark` resolves to dark, whatever the desktop theme. A site with a
  dark variant then paints it from its very first stylesheet; no MyEyes! involved. On a light GTK
  theme (a common Linux setup) this is the difference between a white and a dark first frame.
- **`Status: default`**, not `locked`: the value is a default, `about:config` can still change it.
- **`Type: number`**: without it a bare 0 or 1 can be stored as a boolean (`Policies.sys.mjs` has a
  workaround comment for Windows and macOS booleans).
- **Opt-in** (`--dark-scheme`), not part of the plain `install`: it changes how every site renders
  (sites switch to their own dark variants), which is a choice, not a side effect of the lock.

Not shipped, because it does not work without a cost that defeats MyEyes!:

- **A dark default canvas** (`browser.display.background_color`, `.dark`): `PreferenceSheet.cpp`
  reads these only when `browser.display.document_color_use` is 2 ("always" forced colours). With the
  default 0 the canvas colour comes from the standins of the *light* colour set (white) for a page
  with `color-scheme: normal`, whatever the content scheme is (`LookAndFeel::ColorSchemeForStyle`,
  mode `Used`, returns Light). Forcing it paints every page's background dark, but also replaces
  every colour the page chose, which is what MyEyes!' own themes work on top of.
- **`ui.window` and the other `ui.*` colour prefs**: `nsXPLookAndFeel::GetUncachedColor` returns the
  standin before it looks at them when the content uses document colours.
- **`browser.theme.content-theme`**: it only picks the same content scheme that `content-override`
  sets (it is what `content-override` 2 follows).

## Consequences

- Fixed: pages that ship a dark variant or declare `color-scheme: light dark`, on a light desktop.
- **Not fixed**: an ordinary page without a dark variant still starts white until MyEyes!' sheet
  lands. No allowed pref changes that without forcing every page's colours. The task that asked for
  this ("stop the white flash") is met only for the pages above.
- A site that now switches to its own dark theme and is then also themed by MyEyes! gets two
  darkenings in the manual modes; Auto leaves an already dark page alone (adr/0001). Not tested with
  the add-on loaded.
- `uninstall` takes the entry out; a different value of the same pref that somebody else wrote stays.
- macOS: the same entry is a `Preferences` dict in `/Library/Preferences/org.mozilla.firefox`
  (adr/0004). Not written or tried.

## Revisit when

- The flash on ordinary pages is still a problem after it is measured with the add-on loaded
  (how long the white frame lasts before the sheet lands): then the options are
  `nglayout.initialpaint.delay` and a dark default canvas through an AutoConfig file
  (`defaults/pref/autoconfig.js` + `mozilla.cfg` with `defaultPref`), which does not go through the
  policy's allow-list. It needs files outside `policies.json` (inside the app bundle on macOS, which
  breaks its signature, adr/0004).
- Firefox lets `color-scheme: normal` follow the content scheme for the default canvas.

## Evidence

- Source: `Policies.sys.mjs` read from the installed 162.0's `browser/omni.ja` and, for the prefixes,
  from the `FIREFOX_140_0_RELEASE` tag. The rest is the `FIREFOX_162_0_RELEASE` tag:
  `layout/style/PreferenceSheet.cpp` (colour sets,
  `mUsePrefColors` only for `document_color_use` 2, `layout.css.prefers-color-scheme.content-override`
  picks `mColorScheme`), `widget/nsXPLookAndFeel.cpp` (`GetUncachedColor`, `ColorSchemeForStyle`),
  `layout/base/nsPresContext.cpp` (`DefaultBackgroundColor`).
- Runs 2026-12-13 on an APFS clone (`cp -Rc`) of `/Applications/Firefox.app` (162.0) under `/tmp`,
  headless, fresh throwaway profiles, never the real browser. A page reports
  `matchMedia('(prefers-color-scheme: dark)')` to a local server; a light desktop is emulated with
  `ui.systemUsesDarkTheme=0` (itself a `ui.` pref the policy accepts):
  - dark OS, nothing set: dark. Dark OS + `content-override` 1 in `user.js`: light.
  - light OS: light. Light OS + `content-override` 0 in `user.js`: dark. The same pref through the
    `Preferences` policy, `Status` default: dark; `Status` locked: dark.
  - the file written by `install --dark-scheme --policies-file <clone>/.../policies.json`: dark; after
    `uninstall` (the file is deleted, nothing else was in it): light.
- Same clone, headless `--screenshot`, pixel (20, 20): an unstyled page and a page with
  `html{background:#fff}` stay `#ffffff` with `content-override` 0 and with `background_color` alone;
  with `document_color_use` 2 + `background_color` `#181a1b` both turn `#181a1b`. Those screenshots did
  not follow `content-override` (a `light dark` page stayed dark on a dark OS with the override at 1,
  while the probe above did), so they are used only for the forced-colours row.
- `python3 -m unittest discover -s tests/tools`: 29 tests, 8 of them new for the entry.
- Not measured: the flash itself with MyEyes! loaded (no frames, no timing); top-level `about:blank`
  (the source gives it the preferred scheme, the screenshot run showed white).
