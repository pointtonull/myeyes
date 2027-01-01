# 0020. No content script runs inside Cloudflare's challenge frame

Status: accepted (2026-12-28).

## Context

A report from vivastreet.co.uk's login (2026-12-27, AI Enhance on, site on Auto) said green circles showed over
Cloudflare's "Verify you are human" box, they went away with the add-on off, and Cloudflare then took the visit for a
robot. The box is Turnstile: an iframe on `challenges.cloudflare.com` whose whole job is to tell an ordinary browser
from an automated or tampered one.

MyEyes! ran in that frame like in any other: both content scripts match `<all_urls>` in all frames, so the dynamic
theme added about a dozen `style.darkreader` elements to it (two with the CSS filter), the MAIN-world proxy script
was injected into it, and the engine watched its DOM. Turnstile already follows `prefers-color-scheme` (it rendered
dark in his Firefox, which is dark by ADR 0006), so theming it gains nothing.

## Decision

- Every content script that runs in all frames excludes `*://challenges.cloudflare.com/*`: `exclude_matches` in each
  manifest, and `excludeMatches` in the two MV3 registrations (`ContentScriptManager`). One list,
  `CHALLENGE_FRAME_PATTERNS` in `src/utils/challenge-frames.ts`; a unit test keeps the manifests and the registration
  equal to it.
- Only Cloudflare. hCaptcha and reCAPTCHA are not listed: nothing has shown a problem there.
- This narrows what runs, so no permission changes.

## Alternatives

- Refuse the frame in `Extension.getTabMessage` (answer `CLEAN_UP`): the scripts would still be injected and still
  run their top-of-file code, the proxy included. A manifest exclusion leaves the frame untouched.
- Make the theme gentler inside the frame: the frame is the thing being checked, so any change in it is a risk with
  no gain.

## Consequences

- If a Turnstile box ever renders light in a dark page, MyEyes! will not fix it; it needs the page's own
  `prefers-color-scheme` handling (the widget has `data-theme`).
- The Filter engine still inverts the page around the frame, and its reverse rule for `iframe` covers the box.

## Revisit when

- Another challenge provider (hCaptcha, reCAPTCHA, a bank's bot check) shows the same symptom with the add-on on.
- A report shows the circles or a failed check on a page after this change: then the cause was not our footprint.

## Evidence

The symptom did not reproduce. Headless Firefox with the add-on, dark colour scheme and reduced motion, on
Cloudflare's demo page and local pages with the always-pass, always-block and forced-interactive test keys, with the
Dynamic and Filter engines: the box reached "Success!" with a normal green check every time. vivastreet's own widget
is risk-based and appeared in one of four headless runs.

What was checked is that the frame is untouched. Before: `style.darkreader` count 12 in the challenge frame.
After the change: 0, no proxy script left, `insertRule`, `attachShadow`, `adoptedStyleSheets` and
`customElements.define` all `[native code]`, and the widget's 300x65 area identical pixel for pixel (0 of 19,500
differ) to a run with no extension, while the page around it was still dark (#171b23). Whether Cloudflare now passes
his visits is only confirmed by him visiting vivastreet again.
