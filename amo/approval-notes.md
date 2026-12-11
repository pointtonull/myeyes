Notes for the Mozilla add-on reviewers

MyEyes! is a fork of Dark Reader (MIT). The package is built (TypeScript bundled with rollup, LESS compiled to CSS), so the source archive is attached to this version.

HOW TO BUILD THE SUBMITTED PACKAGE

Tested with macOS 26.7 (arm64), Node.js v26.14.0 and npm 11.21.3. Any recent Node.js should do; nothing else is needed.

1. Unpack the attached source archive (it is `git archive` of the tag `v<version>`) and `cd` into it.
2. `npm ci` (installs the exact versions in package-lock.json).
3. `npm run build:firefox` (about 10 seconds; it ends with "MISSION PASSED").
4. The package is the content of `build/release/firefox/`, zipped. It should match the submitted file.

The same steps are in CONTRIBUTE.md; the package is built from `src/` (`src/manifest.json` merged with `src/manifest-firefox.json`).

THIRD-PARTY CODE IN THE PACKAGE

- `vendor/less/less.min.js` is less.js 4.9.1 with 5 exact-once edits that remove its eval-like code (3 `new Function`, 2 `innerHTML =`). It is generated, not edited by hand: `npm run vendor:less` (tools/vendor-less.mjs) rebuilds it from `node_modules/less`, and src/vendor/less/README.md lists the edits and the hashes. It is loaded into the background page only when AI Enhance has to compile a LESS community style; inline JavaScript and `@plugin` are off.
- Everything else is built from `src/` and the packages pinned in package-lock.json.

REMOTE CONTENT (DATA ONLY, NO REMOTE CODE)

- Dark Reader's per-site fix files (plain text, parsed as data) from raw.githubusercontent.com/darkreader/darkreader: src/background/config-manager.ts, with a bundled copy in `config/` as the offline fallback.
- Only when the user presses AI Enhance: the public style index and CSS files from userstyles.world (src/background/glare-fixer.ts). The CSS is sanitized by src/utils/usercss.ts (remote `url()`, `@import`, `-moz-binding`, `behavior` and `expression()` are dropped), and LESS imports are limited to a short host allowlist (src/utils/less-imports.ts).
- To recolor a page, the background page may download that page's own stylesheets and images again (src/background/utils/network.ts).
- No analytics, no telemetry, no remote JavaScript. The privacy policy is PRIVACY.md.

PERMISSIONS

- `<all_urls>` and content scripts in all frames at document_start: the extension recolors every page, and starts early so the page never flashes white.
- `tabs`: the address of the page, for per-site settings; `captureVisibleTab` for AI Enhance (a small screenshot, analyzed on the device and never stored or sent).
- `storage`: settings. `alarms`: scheduled checks for the automatic mode. `contextMenus`: an optional right-click item.
- `theme`: optional, off by default (setting `changeBrowserTheme`); tints the Firefox window to match the dark page (src/background/window-theme.ts).
- `data_collection_permissions`: required `none`.

OTHER REMARKS

- The extension ID `myeyes@pointtonull.github.io` already has unlisted versions 0.1.0 to 0.1.2, signed on this account. This is the first listed version; it has no `update_url`.
- The debug WebSocket code inherited from Dark Reader is compiled out of release builds (the release package contains no `WebSocket`).
- The popup shows a dimmed "Clean Up" button marked "coming soon": it is a stub and does nothing.
