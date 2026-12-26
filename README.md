<p align="center"><img width="560" alt="MyEyes! — a blob squinting at a bright screen, then happy in glasses" src="brand/reference/before-after.png"></p>

<h1 align="center">MyEyes!</h1>

<p align="center"><strong>Accessibility-first dark mode for every website.</strong><br/>Dark by default, so bright pages never catch you off guard.</p>

<p align="center"><a href="https://addons.mozilla.org/en-US/firefox/addon/myeyes-dark-mode/"><strong>Install from Mozilla Add-ons</strong></a> (Firefox 140 or newer)<br/><a href="https://chromewebstore.google.com/detail/myeyes/jijjnfgoeenpghcobiknjjdabfjmfelm"><strong>Install from the Chrome Web Store</strong></a> (Chrome 106 or newer)</p>

---

**MyEyes!** is an open-source (MIT) browser extension that turns any site dark — proactively, keyboard-driven, and easy on photophobic eyes. It's a rebranded fork of [Dark Reader](https://github.com/darkreader/darkreader): it keeps Dark Reader's proven dynamic-theme engine and its community-maintained per-site fixes (a copy ships with the extension), wrapped in a deliberately small, calm UI: one pane, no tabs, no wall of sliders.

<p align="center">
  <img width="260" alt="The MyEyes! popup" src="brand/screenshots/popup.png">
  &nbsp;
  <img width="260" alt="The popup on a site with its own tweaks: Custom is lit and Reset is available" src="brand/screenshots/popup-custom.png">
  &nbsp;
  <img width="260" alt="The Theme menu, listing saved themes" src="brand/screenshots/popup-theme-menu.png">
</p>

## Features

**Dark by default**

- 🌙 Proactive dark mode for every website, using Dark Reader's dynamic engine, or **Filter+** (a simpler, filter-based engine) when you prefer it.
- 🔄 Community per-site fixes, bundled with the extension, so popular sites keep looking right. They don't update by themselves. *Synchronize sites fixes* (popup gear → *Settings* → *Advanced*, off by default) loads Dark Reader's latest fix files from GitHub each time MyEyes! starts. The list of already-dark sites and the detector hints always stay MyEyes!'s own copy.
- 🖼️ **Tames bright images** (on by default): only things that are surely not photos are inverted (logos, line art, charts and diagrams: flat colour, pixel for pixel), and black logos on transparent backgrounds stay visible. Every photo, product shots on white backgrounds included, is dimmed and never inverted (a negative photo is worse). A dimmed image shows unmodified while the pointer is over it or Tab has focused it. Under Filter+ the engine's own image filter handles photos. There's no switch for it in the UI yet.

**One pane, per site**

- **Disabled · Auto · Enabled** for the current site. *Auto* (every site's default) darkens a page unless it's already dark, *Enabled* always darkens it, *Disabled* leaves it alone.
- **Dynamic · Filter+ · Custom · Theme** cards show where the site's look comes from, with **Brightness, Contrast, Saturation and Sepia** sliders under them.
- **Named, reusable themes.** Move a slider and the site quietly forks its theme (a pink dot marks unsaved changes). *Save*, *Save as…* or *Revert* from the Theme menu, pin any saved theme to any site, or make one the **Default for new sites**.
- **Tweaks aren't lost by accident.** Switching cards or themes parks a site's own settings, and the Custom card brings them back. **Reset** (two clicks) drops them for good.
- **Report a broken page** with the *This page is broken! Help! 😖* button at the bottom of the popup: a page shows you the whole report, with a screenshot whose text is made up and pictures blurred and a list of what still looks wrong. Send it to the author, or open a public GitHub issue instead. Nothing leaves your browser before you press. [What goes in it](PRIVACY.md).

**Keyboard-first**

| Shortcut | Does |
| --- | --- |
| `Alt+Shift+A` | Toggle darkening for this site |
| `Alt+Shift+T` | Next theme for this site: Dynamic → Filter+ → Custom (if the site has tweaks) → each saved theme → … |
| *unbound* | Turn MyEyes! on or off everywhere |
| *unbound* | Next default theme for new sites |

(`Alt` is `Option` on macOS.) Rebind or add the two unbound ones in the extension's Hotkeys options, in Firefox at `about:addons` → ⚙ → *Manage Extension Shortcuts*, or in Chrome at `chrome://extensions/shortcuts`.

**Built for sensitive eyes**

- Every shortcut answers with a small **on-screen confirmation**: what changed, and on which site. It's click-through, never takes focus, honors *reduce motion*, and **stays dark even on pages a filter engine inverts**, so the confirmation itself can't flash you.

<p align="center">
  <img width="540" alt="On-screen confirmations: Filter+ on example.com, Auto on news.ycombinator.com, MyEyes! off" src="brand/screenshots/osd.png">
</p>

<p align="center">
  <img width="420" alt="Hacker News darkened by MyEyes!" src="brand/screenshots/hacker-news-dark.png">
</p>

<p align="center">
  <img width="720" alt="nicklevesque.com before and after MyEyes!: the left half as the site ships, black on white, the right half darkened, the matches keeping their colours" src="brand/screenshots/nicklevesque-before-after.png">
  <br/>
  <sub>A real site, before and after: <a href="https://www.nicklevesque.com/">nicklevesque.com</a>, Nick Levesque's portfolio.</sub>
</p>

<p align="center">
  <img width="720" alt="brookeshaden.com before and after MyEyes!: a gallery of fine art photographs, on white on the left and near-black on the right, the pictures keeping their colours" src="brand/screenshots/brookeshaden-before-after.jpg">
  <br/>
  <sub>And another: <a href="https://brookeshaden.com/">brookeshaden.com</a>, Brooke Shaden's gallery.</sub>
</p>

## Always on (Firefox on Linux)

If you can't be without MyEyes!, let a Firefox policy install it instead of you. It then lives in every profile (new ones too), survives Firefox upgrades, can't be disabled or removed by accident, runs in private windows, and Firefox updates it from [Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/myeyes-dark-mode/) like any other add-on:

```sh
git clone https://github.com/pointtonull/myeyes && cd myeyes
sudo python3 tools/firefox_policy.py install   # writes /etc/firefox/policies/policies.json (merges, keeps a .bak)
python3 tools/firefox_policy.py verify         # starts a throwaway headless Firefox and checks it installs
```

Then restart Firefox and look for MyEyes! in `about:policies` and `about:addons`. If `verify` fails, your distribution's Firefox reads another policy file: pass `--policies-file <firefox dir>/distribution/policies.json` (the Flatpak build can't read `/etc` at all). `uninstall` takes the entry out again. Details in the script's docstring.

Add `--dark-scheme` to `install` and Firefox also tells every page you prefer dark, whatever your desktop theme is. Sites with a dark version of their own (or that declare `color-scheme: light dark`) then paint dark from their first frame, before MyEyes! has run. It does not darken a page that has no dark version: those still start on a white canvas for a moment ([adr/0006](adr/0006-preferences-policy-dark-colour-scheme.md)).

## Roadmap

- **Community userstyles** (UserStyles.world / USO-archive) as a second per-site source next to Dark Reader's fixes. Today UserStyles.world styles are used only when you press *AI Enhance*, which looks for the brightest thing left on the page and tries to fix it, with a community rule if one fits. They aren't a standing per-site source yet, and USO-archive isn't read.
- **AI-enhanced page adaptation using local, on-device models** (declutter, improve readability; nothing leaves your machine). *AI Enhance* works without a model for now, and *Clean Up* is a placeholder in the popup until this lands. A render metric that scores glare against retained page structure is in the tree to judge the results: models advise, pixels decide.

## Contribute 💜

Setup, the build and the dev loop, hard-won tips, and how to open a pull request all live in **[CONTRIBUTE.md](CONTRIBUTE.md)**. You don't need to be a hacker to help (translations, bug reports and feedback count).

> **Easiest start:** open [Claude Code](https://claude.com/claude-code), OpenAI Codex or any coding agent in this folder and say *"Read CONTRIBUTE.md and get me set up to hack on MyEyes!"* It will take it from there.

## Credits

Forked from [Dark Reader](https://github.com/darkreader/darkreader) (© Dark Reader Ltd., MIT) — the upstream `LICENSE` is preserved; see [FORK.md](FORK.md) for provenance.

MIT © Carlos Cabrera
