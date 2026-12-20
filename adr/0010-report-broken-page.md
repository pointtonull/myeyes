# 0010. A flag in the popup reports the broken page as a prefilled GitHub issue

Status: accepted (2026-12-20). Carlos chose to keep the address site only. Not released.

## Context

Reporting a page that MyEyes! breaks should take one or two clicks (Carlos, voice note 121-17968). MyEyes! has no server
and its manifest declared that it collects no data.

## Decision

- A flag button opposite the gear opens `github.com/pointtonull/myeyes/issues/new` with the title and body filled in. The
  person submits it on GitHub. No server, no token, no `labels=` (GitHub answers 404 to people who may not set them).
- The page's address is the site only; any path becomes `/…`. A rule that kept "plain words" let `/jane.doe` through.
- Firefox counts anything handled outside the browser as transmission (add-on policy §6), and its no-prompt exemption is
  only for self-evident, single-purpose add-ons. So `data_collection_permissions` keeps `required: ["none"]` and adds
  `optional: ["browsingActivity", "technicalAndInteraction"]`, asked from the click itself. What is not granted is left
  out, and the form opens either way (`src/utils/report-issue.ts`).

## Consequences

- One extra Firefox prompt the first time.
- The listing and the install prompt no longer say only "collects no data": they also name the two optional types, and a
  new install offers a choice for technical data.
- Reports need a GitHub account and are public.
- A maintainer gets the site, not the page: ask the reporter, who can also add it before submitting.
- Before the release that ships this: update the privacy texts pasted into AMO and the Chrome Web Store, and the Chrome
  store's data-use form.

## Revisit when

- People without a GitHub account need to report.
- Site-only addresses prove too little to reproduce reports.

## Evidence

- <https://extensionworkshop.com/documentation/publish/add-on-policies/> §6 and
  <https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/>, read 2026-12-19.
- `tests/unit/utils/report-issue.tests.ts`; GitHub filled title and body from such a link (2026-12-19).
- Firefox 162, debug build, 2026-12-19: Deny opened the empty template; Allow opened the filled one; the next press
  opened it with no prompt. The popup stayed open under the prompt. Both permissions were then turned off again.
