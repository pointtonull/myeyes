# 0011. A fade from `currentColor` to nothing is painted as the surface, not as text

Status: accepted (2026-12-19)

## Context

A ChatGPT chat had a bright band over the top 80 px of the conversation under the theme (2026-12-19).

The band is an empty overlay with `color: var(--color-surface)` and
`background-image: linear-gradient(to bottom, currentColor 24%, color-mix(in oklab, currentColor 95%,
transparent) 38%, …, transparent)`, the gradient coming from a CSS variable. The engine maps `color` as text,
so the white surface colour stays light, and the gradient modifier left the bare `currentColor` stop as it was:
the fade painted light text colour on the dark page. The `color-mix()` stops went to the canvas colour parser,
which reads `currentColor` as black.

Rewriting `currentColor` in every gradient is wrong: underlines, dividers, select chevrons and gradient-filled
text use it as ink. Nor can the element's own colour decide it: a light source (a surface) and a dark one
(ink) are both light once themed. The shape of the gradient is what a rule can tell.

## Decision

**In a fade along one axis from `currentColor` to fully transparent, `currentColor` becomes what the theme
paints a white gradient stop.** Logic in `surface-fade.ts`, one hook in `getBgImageModifier` (modify-css.ts).

All of these, or the gradient is not a surface fade:

- `linear-gradient` (or `-webkit-`), with no direction, a side or a right angle;
- every colour stop is `currentColor`, a `color-mix()` of it with transparent, or transparent;
- one end is fully transparent and the other is not;
- no hard edge (two different stops at one position, or a pixel or a percent apart);
- the rule does not clip the background to the text or set `-webkit-text-fill-color: transparent`.

Dark scheme only; in a light scheme the stops stay as written.

Any other gradient stop that mentions `currentColor` is now left as written, so a see-through underline is a
tint of the text again and not black.

## Consequences

- Works through a variable, in `background`, `background-image` and a `style` attribute.
- A decorative line drawn as a fade from the text colour (`linear-gradient(to right, currentColor,
  transparent)`) now fades into the page: accepted, on a photophobic user's screen dark is the safe error.
- `background-clip: text` set by **another** rule than the one holding the gradient is not seen: such letters
  would be painted in the page colour.
- The colour is the theme's page background, whatever surface the fade sits on.
- The other side of leaving those stops as written: a `color-mix()` of `currentColor` in a radial, diagonal
  or two-sided gradient used to come out near-black by accident and is now a tint of the light text colour,
  like the bare `currentColor` stops next to it.
- Not covered: Tailwind's `from-current` (its stops are variables), radial and conic gradients.
- Amended 2026-12-20: a `color-mix()` of `currentColor` outside gradients (background, border, variable) is
  kept as written too, and the canvas parser answers "unknown" for any colour made of `currentColor`. The
  same parser now clears its 1x1 canvas, so a see-through colour keeps its own alpha (it was composited over
  the one parsed before: 0.4 read as 0.76, and fully opaque after a solid colour), and answers "unknown"
  for a value the canvas cannot read instead of the previous colour. `tools/color_mix_live_check.py`: 6 of 8
  fail before, all pass after. The cost: on an element whose `color` is a surface colour, a `currentColor`
  background outside a fade is now light, as the bare keyword already was; it was near-black by accident.

## Revisit when

- A fade shows a seam on a card or a sidebar whose background is not the page's.
- A fading line or a gradient-filled word disappears on a site.
- A `from-current`, radial or diagonal `currentColor` fade comes out light.
- A panel or overlay painted with `currentColor` or a `color-mix()` of it comes out light.

## Evidence

- `tools/gradient_live_check.py` (a real headless Firefox, the debug build, 14 cases: ChatGPT's two gradient
  shapes through a variable, a direct, a shorthand and an inline fade; kept as ink: underline, see-through
  underline, divider, shimmer, clipped text, chevron, highlighter, hairline, a button's text). Before: 6 fail,
  the five fades with a stop at luminance 0.79 and the see-through underline near black. After: all pass, the
  fades at 0.010.
- `tests/unit/inject/surface-fade.tests.ts`.
- Not run: a signed-in ChatGPT in its light appearance.
