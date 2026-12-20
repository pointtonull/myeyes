# Toolbar icons

The four toolbar states, as SVG sources. `tools/gen_icons.py` renders them to
`src/icons/me_<state>_<size>.png` (16, 24, 32, 48).

| state | file | when |
|---|---|---|
| `converting` | `enabled_converting.svg` | MyEyes is darkening this page (amber rays) |
| `already_dark` | `enabled_already_dark.svg` | MyEyes is on for the site, the page is already dark (violet rays) |
| `disabled_dark` | `disabled_dark.svg` | MyEyes is off for the site / switched off, page known to be dark |
| `disabled_bright` | `disabled_bright.svg` | MyEyes is off for the site / switched off / can't run, page not known to be dark |

Which state a tab gets is decided in `src/utils/toolbar-icon.ts`.

## Provenance

Drawn by Carlos as `MyEyes-Toolbar-Icons.zip` (2026-11-17, "clean vector
recreations of the approved concept"). Changed here, to fix what the review of
that set found:

- **Lenses** are ellipses (`ry` 14, was a circle of 12), so the glasses fill more
  of the square slot. They were 48-53% of its height when disabled.
- **Disabled glasses** are centred vertically (`cy` 32). The enabled ones stay at
  `cy` 38 to leave room for the rays.
- **Colours** are mid-tones: every stroke is at least 3:1 against both Firefox's
  light (`#f9f9fb`) and dark (`#2b2a33`) toolbars. The originals were 1.4-2.0:1 on
  light (cyan `#00d9ee`, amber `#ffca35`, lavender `#c8a5f8`, the pale grey left
  lens). The disabled-bright grey is now neutral so it isn't mistaken for the
  purple disabled-dark.
- **Rays** are 6 units wide (was 5), to survive 16 px.
- **Outline and drop shadow** (2026-12-20): a toolbar's colour is the theme's, so
  the PNGs get a thin black outline and a shadow below. `tools/gen_icons.py` adds
  them; the SVGs here stay without. The glyph draws at 94% to make room, and the
  shadow's faint tail is cut at the left and right edges.
