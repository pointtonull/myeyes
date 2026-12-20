# Toolbar icons

The four toolbar states, as SVG sources. `tools/gen_icons.py` renders them to
`src/icons/me_<state>_<size>.png` (16, 24, 32, 48).

The blob mascot as one solid shape, one flat colour per state: dark glasses when
MyEyes is on for the site, asleep when it is off.

| state | file | colour | when |
|---|---|---|---|
| `converting` | `enabled_converting.svg` | amber `#b38400`, glasses | MyEyes is darkening this page |
| `already_dark` | `enabled_already_dark.svg` | teal `#009aa9`, glasses | MyEyes is on for the site, the page is already dark |
| `disabled_dark` | `disabled_dark.svg` | violet `#8b69c3`, asleep | MyEyes is off for the site / switched off, page known to be dark |
| `disabled_bright` | `disabled_bright.svg` | grey `#80808c`, asleep | MyEyes is off for the site / switched off / can't run, page not known to be dark |

Which state a tab gets is decided in `src/utils/toolbar-icon.ts`.

## Provenance

Carlos ranked it first of the current set and six solid-colour redesigns
(2026-12-20, `sort_human`; the single open/closed eye came second). Drawn by
`tools/toolbar_options.py`, which keeps all six in `../toolbar-options/`; these
files are copies of `F-blob/`. It replaces the two-colour glasses with rays
(`MyEyes-Toolbar-Icons.zip`, 2026-11-17).

- **Colours** are mid-tones: each fill is at least 3:1 against both Firefox's
  light (`#f9f9fb`) and dark (`#2b2a33`) toolbars, and at least 4.9:1 against the
  black of the glasses and closed eyes.
- **Outline and drop shadow** (2026-12-20): a toolbar's colour is the theme's, so
  the PNGs get a thin black outline and a shadow below. `tools/gen_icons.py` adds
  them; the SVGs here stay without. The glyph draws at 94% to make room, and the
  shadow's faint tail is cut at the left and right edges.
