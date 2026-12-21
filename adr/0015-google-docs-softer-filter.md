# 0015. Google Docs and Sheets stay on the CSS filter, at contrast 80

Status: accepted (2026-12-21).

## Context

`docs.google.com` is darkened with the CSS filter (upstream's choice: the text and grid are drawn on a canvas, which
the dynamic engine cannot recolour element by element). At full contrast the filter turns the white page into pure
black with pure white text: harsher than the rest of MyEyes! (#181a1b / #e8e6e3), and the gridlines of empty cells
all but vanish. The Sheets logo's white cross came out black.

## Decision

- The built-in `docs.google.com` theme has contrast 80 (`GOOGLE_DOCS_CONTRAST`). Under a full inversion that puts
  white at about #1a1a1a and black at about #e6e6e6.
- Stored built-in entries at contrast 100 are moved to 80 when settings load. A site the user tweaked is no longer
  `builtIn` and keeps what they set.
- The title-bar logo is inverted back (`inversion-fixes.config`).
- The other filter sites (Office, SharePoint, OneDrive) are unchanged: nothing has been looked at there.

## Alternatives

- The dynamic engine, with its canvas rule for `docs.google.com`: the grid stayed near black and Google's toolbar
  kept a blue tint. It also depends on a fix list to catch every light element, while the filter inverts everything.
- An entry for `/spreadsheets` only: Docs showed the same pure black and gains the same way. The first matching entry
  wins, so a path entry would also have to be ordered before the host one in every stored settings object.

## Consequences

- Text contrast is lower than before (about 14:1 instead of 21:1), and colours that get inverted back (photos, the
  logo) are slightly flatter.

## Revisit when

- An inserted photo in a sheet shows as a negative, or the editing interface (signed in) leaves something light or
  unreadable: neither was checked.

## Evidence

Headless Firefox, logged out (view only), before and after, on Google's sample document and spreadsheet and two public
sheets with fills and a chart: every page stayed at 2% bright pixels or less. The Docs and Sheets logos show white
on colour again.
