# MyEyes! on the Chrome Web Store: listing text (draft)

Everything the developer dashboard asks for, in the order it asks. Paste each block as it is. The dashboard
takes plain text only (no Markdown), so the description below has none.

Package: `build/release/myeyes-chrome-mv3.zip`, built from a clean `git archive` of the release tag with
`node tasks/cli.js build --release --chrome-mv3` (never from the live working directory). Screenshots are
the AMO ones (`amo/screenshots/`, 1280x800, no alpha), which the store accepts as they are.

## Store listing tab

**Name** (from the manifest): MyEyes!

**Summary** (from the manifest, 115 of 132 characters):

    Accessibility-first dark mode for every website. Dark by default, with reusable named themes and keyboard controls.

**Category**: Accessibility. **Language**: English.

**Description**:

    MyEyes! makes every website dark before it can hurt. It is dark mode built for light-sensitive and photophobic eyes: dark by default, driven from the keyboard, with one calm pane instead of a wall of settings.

    DARK BY DEFAULT
    - Proactive dark mode on every site, with a dynamic-theme engine that recolors the page itself, or Filter+, a simpler filter-based engine.
    - Auto darkens a page unless it is already dark, so sites with their own dark theme are left alone.
    - Community per-site fixes keep popular sites looking right. A copy comes with the extension; loading Dark Reader's latest from GitHub is off unless you turn on "Synchronize sites fixes" in the settings.
    - Tames bright images: logos, line art and charts are inverted, photos are dimmed, and a dimmed image shows unmodified while the pointer is over it.

    ONE PANE, PER SITE
    - Disabled, Auto or Enabled for the current site.
    - Brightness, contrast, saturation and sepia sliders.
    - Named, reusable themes. Save one, pin it to any site, or make it the default for new sites.
    - AI Enhance, only when you press it, finds the brightest thing still left on the page and fixes it with a community style written in plain CSS.

    KEYBOARD FIRST
    - Alt+Shift+A toggles darkening for the current site, Alt+Shift+T switches to its next theme, Alt+Shift+E runs AI Enhance (Alt is Option on a Mac).
    - Three more commands, turning MyEyes! on or off everywhere, switching the default theme and switching the engine, can be bound at chrome://extensions/shortcuts.
    - Every shortcut answers with a small on-screen confirmation that stays dark even on pages that invert their colors, never takes focus, and honors "reduce motion".

    PRIVATE
    No accounts, no analytics, no telemetry, and nothing about the pages you visit is sent to the author unless you report one. To recolor a page, the extension may download that page's own styles and images again. The other files it downloads are public ones you ask for: community styles from userstyles.world when you press AI Enhance, and Dark Reader's per-site fixes from GitHub if you turn on "Synchronize sites fixes".

    The report button in the popup is for broken pages: it first shows you the whole report, with the site (never the page's path), a screenshot with made-up text and blurred pictures, the parts that still look light or hard to read (tag and class names and colors), your settings for the site and your versions. Send it to the author by mail, through Google, or open a public GitHub issue instead. Nothing leaves your browser before you press. Privacy policy: https://github.com/pointtonull/myeyes/blob/main/PRIVACY.md

    OPEN SOURCE
    MyEyes! is free software under the MIT license, built on Dark Reader (https://github.com/darkreader/darkreader, MIT, (c) Dark Reader Ltd.). It is an independent project, not affiliated with or endorsed by Dark Reader. Source code, bug reports and contributions: https://github.com/pointtonull/myeyes

**Screenshots** (1280x800, in this order and with these captions in mind):

1. `amo/screenshots/1-before-after.png`: a bright page hurts, MyEyes! makes it dark before you see it.
2. `amo/screenshots/2-dark-by-default.png`: Hacker News darkened, with the one-pane popup.
3. `amo/screenshots/3-themes.png`: save a tweak as a named theme and pin it to any site.
4. `amo/screenshots/4-on-screen-confirmation.png`: every shortcut answers with a small on-screen confirmation that stays dark.

**Small promo tile** (440x280, required by the dashboard): `chrome-store/promo-tile-440x280.png`, opaque, dark, made by
`python3 tools/gen_promo_tile.py` from the app icon (a draft for Carlos to look at; no marquee tile is needed).

**Icon**: the 128x128 icon is inside the package (`src/icons/me_128.png`); the dashboard asks for it again as a file.

**Homepage URL**: https://www.pointtonull.dev/myeyes/
**Support URL**: https://github.com/pointtonull/myeyes/issues

## Privacy practices tab

**Single purpose**: Make web pages dark, with per-site and named-theme settings, so that bright pages do not hurt light-sensitive eyes.

**Permission justifications** (the manifest's `permissions`, `optional_permissions` and `host_permissions`; the release manifest lists `activeTab`, `alarms`, `fontSettings`, `scripting`, `storage`):

- `host_permissions` `*://*/*` (and content scripts in all frames at `document_start`): the extension recolors every page the user opens, and it must start before the page paints so that a bright page never flashes. It reads a page's styles and colors to darken them and downloads that page's own stylesheets and images again when it needs to recolor ones served from another domain. It sends nothing about the page anywhere, except in a report the user sends (see Data usage).
- `scripting`: injects the dark theme, and its removal, into the open tabs (including tabs that were already open when the extension was installed or updated).
- `storage`: saves the user's settings, themes and per-site choices.
- `alarms`: a one-minute alarm that wakes the background service worker (Chrome stops an idle one) so the extension's state and shortcuts keep working, the switch-on-schedule setting (`auto-time-alarm`), and the expiry of the short-lived cache of downloaded stylesheets and images (`network`).
- `fontSettings`: reads the list of fonts installed in the browser (`chrome.fontSettings.getFontList`, `src/ui/utils.ts`) so the settings pane can offer them in its font picker.
- `contextMenus` (optional, off until the user turns it on in the settings): an optional right-click menu "MyEyes!" with three entries: turn on or off everywhere, toggle the current site, switch engine.
- `activeTab`: AI Enhance's screenshot (`tabs.captureVisibleTab`, `src/background/glare-fixer.ts`). Chrome requires `<all_urls>` or `activeTab` for that call and the docs do not say that `*://*/*` is enough, so the manifest asks for `activeTab`: Chrome grants it for the one tab the user is on only when they click the toolbar button or press the extension's shortcut, and the screenshot is only taken on such a press. It adds no install warning. The picture is small, analyzed on the device to find the brightest area, neither stored nor sent. The report button takes the other one, on its own press: it is painted over on the device so that no text or picture is readable (adr/0012), shown on the extension's report page, and leaves the browser only if the user presses Send there or pastes it into a GitHub issue (adr/0013). NOT tested in Chrome (adr/0009).

**Remote code**: No. The extension downloads data only: community CSS when the user presses AI Enhance, and Dark Reader's per-site fix files only if the user turns on "Synchronize sites fixes" (off by default; a copy is in the package). No remote JavaScript is run. The CSS is sanitized first (remote `url()`, `@import`, `behavior` and `expression()` are dropped, and `@import`s are limited to a short list of hosts).

**Data usage** (the report button, adr/0013, decides it):

- A package without the report button (the one submitted 2026-12-19, from `65c5ceec8`) collects no user data: tick nothing.
- With the first package that has it, tick **Web history** (a report carries the site's address, origin only; the policy's FAQ counts domains as web browsing activity) and **Website content** (the redacted screenshot and the list of tag and class names and colors, when the user sends them to the author). Nothing is collected unless the user presses a button on the report page, which shows all of it first.
- Before that package goes up: the `PRIVACY.md` that describes the report page must be on `main` (the store reads that one), and the report page must be tried in Chrome itself, which has not been done. Already in place: the receiver is deployed and `REPORT_ENDPOINT` set (adr/0013, do not deploy it again), and the Limited Use statement the user-data FAQ asks for is in `PRIVACY.md` on `main` (section "Chrome Web Store Limited Use", PR #30), one click from the homepage https://www.pointtonull.dev/myeyes/.

In both cases certify that the data is not sold, not used for anything unrelated to the single purpose, and not used for creditworthiness or lending. The dashboard can't be edited while an item is in review.

**Privacy policy URL**: https://github.com/pointtonull/myeyes/blob/main/PRIVACY.md (the file now also covers Chrome's sync and Chrome's own update checks; the store reads the version on `main`, and PR #25 put it there on 2026-12-19, merge commit `65c5ceec8`).

## Distribution tab

Public, all regions, free. Visibility could start as "Unlisted" (reachable by link only) while the review runs.
