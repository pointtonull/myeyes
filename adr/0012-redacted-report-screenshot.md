# 0012. The report button copies a screenshot with the text made up and the pictures blurred

Status: accepted (2026-12-20). Not released. Works in Firefox 162; not tried in Chrome. Amended the same day by
adr/0013: the report page can send the picture to the author, so `websiteContent` is now declared, and the clipboard
copy belongs to its GitHub button only.

## Context

A broken page is hard to describe and easy to show, but a screenshot holds whatever the person was reading. Carlos asked
whether it can be taken automatically, or replaced by a generated picture with random text. The report (adr/0010) is a
GitHub `issues/new` link: it carries text only, and there is no server or token to upload with.

## Decision

- The press copies a PNG to the clipboard and the issue body asks to paste it. The extension sends the picture nowhere.
- The picture is the real screenshot painted over, so it keeps the colours and layout the report is about:
  - a content script answers with the boxes of text and pictures (`src/inject/redaction-map.ts`). It only reads the page,
    and no page text leaves it;
  - the popup captures the visible tab and paints a copy (`src/utils/redaction.ts`): each text box is wiped with its
    background colour and gets random words in its ink colour, each picture becomes at most 8 by 8 blocks.
- When in doubt there is no picture, and the form opens all the same: no answer from the page, pinch zoom, another tab
  showing before or after the capture, a capture that is not the size of the mapped window, a window that changed
  meanwhile, or more than 5 seconds. The page is mapped before and after the capture and both sets of boxes are covered.
- No picture for someone who keeps the page's address back (adr/0010).
- `data_collection_permissions` stays as it was, without `websiteContent`: the add-on transmits no page content, a paste
  is the person's own act, and declaring it would widen what every install is told. One line to add if AMO asks.

## Alternatives

- A picture drawn from the boxes alone, with no capture: it cannot show what is wrong (a colour, a border, an image).
- Changing the page's own text and then capturing: the page flashes, its scripts see the change, and a miss stays.
- Asking the person to take the screenshot: it holds their real text.

## Consequences

- A press replaces what was on the clipboard.
- Random words have the length and place of the real ones, so the shape of the page's text shows.
- Only the visible part of the page. A very long page takes about half a second.
- Frames, canvases and videos are only blocks: a page broken inside one of them does not show it.
- Shown as they are: pictures up to 24 px (icons), words drawn as shapes (a logo in inline SVG), one-letter and
  `::marker` content from a stylesheet, images a stylesheet puts in `::before`/`::after`, `border-image` or a list
  marker, and tiled or vector backgrounds. Words outside their element's box (a large `text-shadow`, a positioned
  pseudo-element) can show too. This is why the issue body says to look at the picture before submitting.
- The leak check covers Firefox. Where Chrome puts its scrollbar on right-to-left pages is not tried.

## Revisit when

- A report's picture shows readable text: add the case to `tools/redaction_check/page.html`.
- The blocks hide what reports are about.
- AMO's review wants `websiteContent` declared.

## Evidence

- `python3 tools/redaction_check.py` (`just myeyes check-redaction`), 2026-12-20: three pages (left to right, right to
  left, 3000 rows), twice each with other secret text, in five variants (scrollbars, overlay scrollbars, scrollbar on the
  left, 150 % scale, unthemed). No pixel of a redacted picture followed the secrets; 28 000 or more of the untouched one
  did. It found two leaks on the way: blocks averaged from text over a photo, and a capture of a tab other than the
  mapped one.
- `tests/unit/utils/redaction.tests.ts`.
- Two real presses in Firefox 162 on the test page, 2026-12-20: one with the data permissions already granted, one where
  Firefox had to ask first. Each time a PNG with made-up words was on the clipboard within 3 s and the issue form opened
  asking to paste it. With the prompt, nothing was copied before Allow, so the clipboard write survives the prompt.
