Notes for the Mozilla add-on reviewers

MyEyes! is a fork of Dark Reader (MIT). The package is built (TypeScript bundled with rollup, LESS compiled to CSS), so the source archive is attached to this version.

HOW TO BUILD THE SUBMITTED PACKAGE

Tested with macOS 26.7 (arm64), Node.js v26.14.0, npm 11.21.3.

1. Unpack the attached source archive (`git archive` of the tag `v<version>`) and `cd` into it.
2. `npm ci` (installs the exact versions in package-lock.json).
3. `npm run build:firefox` (it ends with "MISSION PASSED").
4. The package is the content of `build/release/firefox/`, zipped. It should match the submitted file.

THIRD-PARTY CODE IN THE PACKAGE

- `vendor/less/less.min.js` is less.js 4.9.1 with 5 exact-once edits that remove its eval-like code (3 `new Function`, 2 `innerHTML =`). It is generated, not hand-edited: `npm run vendor:less` rebuilds it from `node_modules/less`, and src/vendor/less/README.md lists the edits and hashes. It loads into the background page only when AI Enhance compiles a LESS community style; inline JavaScript and `@plugin` are off.
- Everything else is built from `src/` and the packages pinned in package-lock.json.

REMOTE CONTENT (DATA ONLY, NO REMOTE CODE)

- Dark Reader's per-site fix files (plain text, parsed as data), bundled in `config/`. Only with "Synchronize sites fixes" on (off by default) does src/background/config-manager.ts fetch them from raw.githubusercontent.com/darkreader/darkreader.
- Only when the user presses AI Enhance: the public style index and CSS files from userstyles.world (src/background/glare-fixer.ts). The CSS is sanitized by src/utils/usercss.ts (remote `url()`, `@import`, `-moz-binding`, `behavior` and `expression()` are dropped); LESS imports are limited to a short host allowlist (src/utils/less-imports.ts).
- To recolor a page, the background page may download that page's own stylesheets and images again (src/background/utils/network.ts).
- No analytics, no telemetry, no remote JavaScript. The privacy policy is PRIVACY.md.

PERMISSIONS

- `<all_urls>` and content scripts in all frames at document_start: the extension recolors every page, and starts early so the page never flashes white.
- `tabs`: the page address, for per-site settings; `captureVisibleTab` for AI Enhance, and for the report flag, which paints over text and pictures and copies it to paste. The extension sends no screenshot.
- `storage`: settings. `alarms`: scheduled checks for the automatic mode. `contextMenus`: an optional right-click item.
- `theme`: optional, off by default; tints the Firefox window to match the dark page.
- `data_collection_permissions`: required `none`; optional `browsingActivity`, `technicalAndInteraction` for the popup's report flag, which opens a prefilled GitHub issue (src/utils/report-issue.ts).

OTHER REMARKS

- Unlisted 0.1.0 to 0.1.2 exist on this account; listed versions start at 0.1.3, without `update_url`.
- The popup's dimmed "Clean Up" button ("coming soon") is a stub.
