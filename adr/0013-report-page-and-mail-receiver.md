# 0013. The report button opens a report page that can mail the author

Status: accepted (2026-12-20). Not released. The receiver was deployed the same day and `REPORT_ENDPOINT` holds its
address.

## Context

Most people who would report a broken page do not know GitHub, and issues there are public. An `issues/new` link
carries text only, so the screenshot of adr/0012 had to be pasted by hand. Carlos asked for a form that gets it already
attached.

## Decision

- The report button drafts the report while the popup is open (the reported tab is showing then), keeps it in
  `storage.local`, and opens `ui/report`. The page reads the draft once, removes it, and shows all of it. Nothing leaves
  the browser before a press there.
- **Send to the author** posts JSON to a Google Apps Script web app (`tools/report-receiver`), which mails it, with the
  screenshot attached, to the account that deployed it. It can send mail as that account and read its address, no more:
  no Drive, no database, no secret in the add-on.
- **Open a public GitHub issue instead** keeps the route of adr/0010: a prefilled link, the screenshot on the clipboard.
- Besides the screenshot, a **style list** (`src/inject/style-list.ts`, `src/utils/style-list.ts`): the elements in view
  that are still light or hard to read, with their colors themed and as the page wrote them. Tags and class names, no
  page text, no ids. The page's own colors are read by disabling the theme's sheets and enabling them again inside one
  script task, so no frame is painted without them.
- The consent is asked on the report page, from the press. `websiteContent` joins the optional data types, for the
  screenshot and the style list; this changes adr/0012, which left it out because the add-on then sent no page content.
- Chrome's consent panel in the popup (adr/0010) is gone: the report page is the disclosure and the press is the
  agreement. Parts are left out with their boxes.
- The two buttons, the status and the hint are a bar pinned to the bottom of the window: no scrolling to send, and the
  page still reads note, what would go, press. Not at the top, where one could send without having seen the picture.
- The POST is `text/plain` (no preflight, which Apps Script cannot answer), with no cookies and no referrer, and counts
  as sent only on `{"ok":true}`.
- **A confirmed send replaces the page with `ui/thanks`** (2026-12-26): the mascot, "Thank you!", that the report
  reached the author and that there is no reply, and a Close button (Enter or Esc). `location.replace`, so Back does not
  return to a form whose draft is gone; the address carries nothing of the report. A refusal or failure stays on the
  form, with the draft, so the person can try again. The GitHub route is unchanged. The page is still: no animation.

## Alternatives

- Google Forms: a file upload makes the person sign in to Google, and the picture would have to be attached by hand.
- An anonymized copy of the DOM instead of a picture: much more work to make safe, and it still does not show what the
  person sees.
- Saving reports to Drive: a wider authorization and a store to keep clean, for nothing that a mail does not do.

## Consequences

- Installs are told of one more optional data type, *web site content*.
- The receiver's address is in the public source, so anyone can post to it. It takes only the report's shape, caps sizes
  and stops after 20 a day; junk can use up a day's reports.
- A report is untrusted text from a stranger, also when an assistant reads the mail.
- A report has no sender, so the author cannot ask for more.
- Google runs the receiver and the mail: it sees the report, the IP address and, from Firefox, the `Origin`
  `moz-extension://<uuid>`, which is random for each profile. The script cannot read either.
- In Chrome the GitHub link always carries the site's address: there is no box for it.
- Pages in a filter mode get no style list: their computed colors are not the ones seen.
- **With the release that ships this**: update the AMO and Chrome Web Store texts, and tick *Website content* and
  *Web history* in Chrome's data-use form.
  - Chrome: done with the 0.1.8 submission, 2026-12-26 (adr/0009); the dashboard stays locked while it is in review.
  - AMO: description and privacy policy applied 2026-12-26 (`amo_submit.py description`, `privacy`), at Carlos's go
    just before the 0.1.8 deploy; AMO still served 0.1.7 then, so until 0.1.8 is public the listing describes the
    report page that 0.1.7 does not have. Read back from AMO's public API (a cache-busted fetch; the plain URL stays
    cached about 6 minutes): the description has the report paragraph and "Three more commands", the policy has
    "Send to the author".

## Revisit when

- Reports cannot be acted on without asking back: a field for an address.
- Junk reaches the daily cap.
- The style list misses what reports are about.

## Evidence

- `tests/unit/utils/report-issue.tests.ts`, `send-report.tests.ts`, `style-list.tests.ts`, `report-receiver.tests.ts`
  (the script run with stand-ins for Google's services).
- Firefox 162, debug build pointed at a stand-in receiver on the same Mac, 2026-12-20: the report page showed the
  redacted picture and the style list of a test page; a `requestAnimationFrame` probe saw no light frame (6179 frames);
  Send posted `text/plain` with no `Referer` or `Cookie`, once; with `websiteContent` off, Firefox asked and nothing was
  posted until Allow. A refusal is tested in Jest only.
- Deployed receiver, 2026-12-20 (Apps Script project *MyEyes! reports*, version 1, asking only to send mail and read the
  address): a POST with a bad site answered `{"ok":false,"error":"bad site"}` and a good one `{"ok":true}`; then Send on
  the report page (Firefox 162, debug build) showed *Sent*, and the mail arrived with `screenshot.png`.
- Chrome 159, 2026-12-26 (`tools/chrome_report_check.py`, the 0.1.8 zip from the `v0.1.8` tag loaded unpacked in a
  throwaway Chrome through `chrome.ui_check`): the popup button opened the report page with the screenshot, the style
  list and "MyEyes! 0.1.8"; Send answered *Sent*, and the mail arrived with `screenshot.png`, the site as
  `127.0.0.1:PORT` and the "Still light" line. The extension's error list holds only the known `navigate-to` CSP
  warning (adr/0009) and a Chrome deprecation warning about `position-visibility`.
- Thank-you page, 2026-12-26: the debug Firefox bundles of `ui/report` and `ui/thanks` served over loopback HTTP as plain
  pages, with `chrome.*` and `fetch` mocked (nothing was posted) and driven in a FoxMCP background tab. Send: one POST,
  the tab became `ui/thanks` with `history.length` still 1 (`replace`), the mascot loaded, the Close button had focus,
  Esc and the button each asked `tabs.remove` for the tab. `install-firefox` then loaded the build. Not tried: a real
  send from the `moz-extension://` page (the live receiver mails the author) and Chrome.
