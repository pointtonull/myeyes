# 0023. At-rules in a shadow root's adopted sheets are themed in Firefox

Status: accepted (2026-12-31).

## Context

A report from skills.google's sign-up (2026-12-29, site on Auto, Dynamic) said: "Day and Year are impossible to pick
from the background (dark font on dark background)". Its style list named `md-outlined-field > div.input-wrapper >
input.input` (text `#1f1f1f` on `#181a1b`, contrast 1.1) and the red "Required" line under a field (`#b3261e` on
`#181a1b`, 2.7). The fields are Material Web text fields (`md-outlined-text-field`, Lit).

Material Web keeps every style of `md-outlined-field` inside `@layer styles { ... }` of a constructed stylesheet
(`shadowRoot.adoptedStyleSheets`), including `:host { --_content-color: var(--md-sys-color-on-surface, ...) }` and
`.content { color: var(--_content-color) }`. The text field's own sheets have no layer, which is why its caret colour
was themed and its text was not.

In Firefox the engine reads adopted sheets through `wrappedJSObject` (`adopted-style-manger.ts`), so their rules are
objects of the page's realm. `isLayerRule`, `isSupportsRule` and `isContainerRule` asked
`rule instanceof CSSLayerBlockRule` (the content script's own class), which is false for such a rule. The rule then
fell to the "not supported" branch of `iterateCSSRules` (a `logWarn`) and got no override. `isStyleRule` and
`isMediaRule` duck-type, which is why unlayered rules in the same sheets were themed. A `@layer` in a page's own
`<style>` was themed before the fix too (the `document` probe below): only adopted sheets, which are read through
`wrappedJSObject`, were affected. Chrome has one realm and is not expected to be affected (not measured). Upstream Dark Reader (`df8435996`, fetched 2026-12-31) has the same three
`instanceof` checks.

## Decision

- `css-rules.ts` asks `Object.prototype.toString.call(rule) === '[object CSSLayerBlockRule]'` (and the same for
  `CSSSupportsRule`, `CSSContainerRule`) through one helper, `isRuleOfInterface`. The interface name in
  `Symbol.toStringTag` is the same in every realm, for an Xray object as for the page's own.
- All three checks change together: they fail the same way, and a `@supports` or `@container` block in a constructed
  sheet is as common as `@layer`.
- `tools/adopted_layers_live_check.py` is the regression check, a throwaway headless Firefox with a custom element whose
  adopted sheet has the colour behind `@layer` (and through a custom property set in `:host` inside it), `@supports`
  and `@container`. A karma test cannot see the bug: it runs the engine in the page's own realm, where `instanceof`
  works.
- No permission changes.

## Evidence

- `adopted_layers_live_check.py` on the build without the fix: `plain` and `document` light (luminance 0.642), `layer`,
  `supports` and `container` all `rgb(31, 31, 31)` (0.014), exit 1. With the fix: all five 0.642, exit 0.
- A replica of the sign-up row with the real Material Web 2.5.0 (`md-outlined-text-field`, Day and Year as number
  fields): input text `rgb(31, 31, 31)` before, `rgb(201, 213, 201)` after, for the filled, empty-required and
  placeholder fields; the error line `rgb(179, 38, 30)` before, `rgb(227, 94, 86)` after.
- The real sign-up page could not be loaded: he is signed in, so `/users/sign_up` redirects to the dashboard.

## Revisit when

- A page shows other at-rules in adopted sheets that stay unthemed (`@scope`, `@starting-style`): `iterateCSSRules`
  has no branch for them and logs "CSSRule type not supported".
- Upstream changes the three predicates: take theirs and keep the check.
