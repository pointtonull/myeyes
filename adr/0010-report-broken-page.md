# 0010. A flag in the popup reports the broken page as a prefilled GitHub issue

Status: accepted (2026-12-20). Carlos chose to keep the address site only. Released in 0.1.7. Amended the same day by
adr/0013 (not released): the press opens the add-on's report page, GitHub is its second route, and Chrome's consent
panel is gone.

## Context

Reporting a page that MyEyes! breaks should take one or two clicks (Carlos, voice note 121-17968). MyEyes! has no server
and its manifest declared that it collects no data.

## Decision

- A flag button at the bottom of the popup's main pane, labelled "This page is broken! Help! 😖", opens
  `github.com/pointtonull/myeyes/issues/new` with the title and body filled in. The person submits it on GitHub. No
  server, no token, no `labels=` (GitHub answers 404 to people who may not set them). Up to 0.1.7 it was an unlabelled
  round flag opposite the gear, too easy to miss (changed 2026-12-20, Carlos).
- The page's address is the site only; any path becomes `/…`. A rule that kept "plain words" let `/jane.doe` through.
- Firefox counts anything handled outside the browser as transmission (add-on policy §6), and its no-prompt exemption is
  only for self-evident, single-purpose add-ons. So `data_collection_permissions` keeps `required: ["none"]` and adds
  `optional: ["browsingActivity", "technicalAndInteraction"]`, asked from the click itself. What is not granted is left
  out, and the form opens either way (`src/utils/report-issue.ts`).
- Chrome has no such prompt, and the Web Store's user data policy (FAQ 10) wants the disclosure in the extension's own UI
  and a specific action agreeing to it before the data is handled. So a Chrome build's flag first shows a panel in the
  popup: where the text goes, the three things in it, when GitHub receives them, *Allow and open* and *Open without
  these*. Esc or a click outside opens nothing. It asks at every press and stores nothing, so there is no answer to take
  back, and a report stays at two clicks.

## Consequences

- One extra Firefox prompt the first time. In Chrome, one extra click every time.
- The listing and the install prompt no longer say only "collects no data": they also name the two optional types, and a
  new install offers a choice for technical data.
- Reports need a GitHub account and are public.
- The press also copies a redacted screenshot to paste into the issue (adr/0012).
- A maintainer gets the site, not the page: ask the reporter, who can also add it before submitting.
- Before the release that ships this: update the privacy texts pasted into AMO and the Chrome Web Store, and the Chrome
  store's data-use form.

## Revisit when

- People without a GitHub account need to report.
- Site-only addresses prove too little to reproduce reports.
- Being asked at every press in Chrome is a nuisance: remember the yes, with a place to take it back.

## Evidence

- <https://extensionworkshop.com/documentation/publish/add-on-policies/> §6 and
  <https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/>, read 2026-12-19.
- `tests/unit/utils/report-issue.tests.ts`; GitHub filled title and body from such a link (2026-12-19).
- Firefox 162, debug build, 2026-12-19: Deny opened the empty template; Allow opened the filled one; the next press
  opened it with no prompt. The popup stayed open under the prompt. Both permissions were then turned off again.
- <https://developer.chrome.com/docs/webstore/program-policies/user-data-faq>, read 2026-12-20. It does not say what
  closing a consent panel or a preselected button should do.
- Chrome build's popup under `tools/preview_popup.py` (Firefox with a mock `chrome`), 2026-12-20: the press opened
  nothing; each button opened its form; Esc (the panel has the keyboard) and an outside click closed it and opened
  nothing. **Not tried in Chrome itself** (adr/0009).
- The labelled button at the bottom, same tool, 2026-12-20: nothing clipped, the logo still centred, dimmed on a
  protected page, not shown in Advanced Tweaks; in the Chrome build its press still opened the consent panel.
