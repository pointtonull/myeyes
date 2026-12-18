# 0008. The fill of a checked control is lifted off the dark page

Status: accepted (2026-12-16)

## Context

Carlos's report (a screenshot of an Ashby job application, 2026-12-16): a selected radio showed a light ring
around a dark navy dot on the dark page, "dark over dark", nearly invisible.

Cause, read from the real page in his Firefox: the dot is `._checked ._circle { background-color:
var(--colorPrimary600) }`, `#020A47`. The engine maps the same brand variable once per use: the border
mapping lifts a dark colour (the ring, `#807769`), the background mapping keeps a dark colour dark by design
(`modifyBgHSL`: dark stays dark, so panels and headers do not turn bright). So the dot came out `#020839`,
1.1:1 on the page `#181a1b`. WCAG 1.4.11 asks 3:1 for the parts of a control that show its state.

A global floor for dark chromatic backgrounds was rejected: the colour mapping cannot know the size of what it
paints, and a big navy panel at 3:1 is a bright slab on a photophobic user's screen.

## Decision

**Lift the `background-color` of a rule whose selector is about the checked state, when the colour the page
wrote is a mark.** Where: `getModifiableCSSDeclaration` (modify-css.ts), logic in `checked-fill.ts`.

- Which rules: the selector, without its `:not(...)` groups, mentions `checked` (`:checked`, `.is-checked`,
  `._checked_132c8_90`, `[aria-checked="true"]`, `[data-state=checked]`). `background-color`, and `background`
  when the page writes `var(--x)` (a var shorthand is not split into longhands).
- Which colours: the source colour is opaque and not pale (HSL lightness below 0.75). A mark was ink on the
  light page; a pale tint (a selected radio card, `#e8f0fe`) was a surface and keeps the engine's dark. The
  source of a `var(--x)` is resolved from the page's own variable values (`VariablesStore.resolveSourceValue`);
  an unresolvable source is not lifted.
- How: CSS relative colour, `oklch(from <modified> max(l, calc(F * min(1, c / 0.05))) c h)`. The same
  expression works on a plain colour and on `var(--darkreader-bg--x)`. The chroma factor leaves a neutral
  alone (a white knob or segment stays what the engine made it). `F` is the OKLCH lightness whose luminance
  is 3:1 against the dark-scheme background, plus 0.04 because a saturated blue has less luminance than a
  grey of the same OKLCH lightness (about 0.547 on the default page).
- Dark scheme only. Guarded with `CSS.supports` on the exact emitted expression; without relative colour
  support the colour is left as it was (the old behaviour).

## Consequences

- A checked radio dot, checkbox fill or switch track painted with a dark brand colour reaches 3.4 to 3.7:1
  on the default dark page, and a white tick on it stays at 3.8 to 4.2:1.
- A selected navy tab or row (a dark source, not pale) is lifted too: an accepted false positive, the
  selection becomes visible.
- Only a checked-state selector triggers it. A button or a header painted with the same brand colour is not
  covered (see Revisit when).
- The unchecked ring is 2.4:1 (`#51575b`, from the border mapping): not dark over dark, left alone.

## Revisit when

- A dark brand-colour fill outside a checked rule (a primary button, a selected tab marked by `aria-selected`)
  is reported invisible: the same lift on a wider set of selectors, with the same pale-source gate.
- A site gives the same variable a pale and a dark value in different scopes (the resolved source is the last
  definition seen).

## Evidence

- `tools/control_live_check.py` (a real headless Firefox, the debug build, 18 cases: Ashby's markup, plain,
  `aria-checked`, `background` shorthand with a colour and with a variable, vivid blue, dark red, dark green,
  Bootstrap `#0d6efd`, Material `#1a73e8`; kept dark: a navy panel, a white segment, an unchecked dot, pale
  cards with a colour and with a variable, a pale selected row). Without the fix 10 cases fail, the Ashby dot
  at 1.10:1; with it all pass, the dot at 3.53:1.
- `tests/unit/inject/checked-fill.tests.ts`.
