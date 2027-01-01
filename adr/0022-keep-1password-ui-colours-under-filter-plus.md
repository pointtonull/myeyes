# 0022. Filter+ gives 1Password's own controls their colours back

Status: accepted (2026-12-29).

## Context

A report from vivastreet.co.uk's login (2026-12-27, site on Auto, Filter+) said: "the 1password helper went from grey
(original color) to white". The helper is the pill 1Password draws in a login field. 1Password picks its dark or light
artwork from `prefers-color-scheme`, which is dark in his Firefox (ADR 0006), so the pill is dark (`#141414`) and its
"Sign in" popover is dark. Filter+ puts `invert(100%) hue-rotate(180deg)` on `html`, which turns both light. The
dynamic theme does not touch them.

Measured in his Firefox 162 on that page: with only the `html` filter the pill came out light grey/white. On a probe
page: a white iframe in a top-layer popover came out black under a filter on `html` (the page's filter reaches the top
layer, and 1Password's popover is one), and stayed white under a filter on `body` (it does not).

The legacy SVG filter engine is still reachable (the Mode drop-down offers it, labelled "Filter+" like the CSS one; a
report's `Look:` line says "SVG filter" for it since 2026-12-29, "Filter+" only for the CSS one). In Firefox the background sends it as `ADD_CSS_FILTER` with a stylesheet
that puts the embedded SVG data URL on `body`; only Chrome gets `ADD_SVG_FILTER` (`url(#id)` on `html`).

Filter+ already re-inverts pictures and the `INVERT` fixes with an author rule. That cannot reach these controls:

- 1Password's hosts (`com-1password-button`, `-menu`, `-notification`, `-modal`, `-uso`) get `all: initial !important`
  from a user-origin stylesheet (`scripting.insertCSS({origin: 'USER'})`). A user-origin `!important` beats an author
  `!important`: measured, the host's computed `filter` stayed `none` with our rule on it.
- A filter on a host would not be safe anyway: it becomes the containing block of the `position: fixed` button inside
  it, and the host is a 0x0 box, so the button would move.

## Decision

- Under the filter engines only, `src/inject/extension-ui.ts` puts `#op-button, iframe { filter: <the pictures' reverse
  filter> !important }` (the iframe part is qualified in the third bullet) in a `<style>` inside the shadow root of each
  1Password host. The roots are closed;
  `shadowRootOf` (`openOrClosedShadowRoot` in Firefox, `chrome.dom` in Chrome) reaches them. Measured: the pill is dark
  again and its rect does not move; the re-inverted iframe in the top layer is back to its own colours.
- The hosts are made lazily (a field gets focus, a popover opens), so a `MutationObserver` on the document finds them
  as they come, and a second one on each root puts the rule back if the add-on clears the root.
- Whether the popover's iframe is re-inverted depends on whether the page's filter reaches the top layer
  (`filterReachesTopLayer`): known only for the CSS filter in Firefox (on `html`). Otherwise (the SVG filter in Firefox,
  on `body`; Chrome, not measured) the rule for iframes is `:host(:not(:popover-open)) iframe`, so an open popover is
  left as it is: no worse than before, and never turned white by a re-invert of something that was not inverted.
- The engine decides: the CSS filter (`ADD_CSS_FILTER`, with `theme.engine` telling the SVG filter in Firefox apart),
  and Chrome's `ADD_SVG_FILTER`, start it; the dynamic theme, the static theme, a clean-up and a page found dark by
  itself stop it and take the rules out. A change of engine replaces the rules.
- The reverse value is the CSS one in every engine. The SVG engine's own reverse matrix is not used: it is close to
  `invert(100%) hue-rotate(180deg)`, and `url(#id)` inside a closed root was not tried.
- The reverse filter is `REVERSE_FILTER`, exported from `generators/css-filter.ts`, the value the pictures get.
- No permission changes.

## Alternatives

- Add the hosts to `INVERT` in `inversion-fixes.config`: an author rule, defeated by the user-origin sheet (above).
- Insert a user-origin stylesheet from the background: it would have the same host-level filter problem (the button
  moves), and it cannot reach a closed shadow root.
- Tell Carlos's 1Password to use its light theme: the fix belongs in MyEyes!, and a light pill inverted would be dark
  on a page that is not.

## Revisit when

- Another add-on's injected controls (Bitwarden, Dashlane) are reported: each needs its hosts and leaf selectors added
  to `HOSTS` and `extensionUiCSS`; a general rule for "anything an add-on injects" has no way to recognise it.
- 1Password renames its elements or the button's id: `tests/inject/extension-ui.tests.ts` uses the current ones, so
  only a look at the real page notices.
- The popover is reported white or inverted in Chrome: measure whether a filter on `html` reaches the top layer there;
  if it does, `filterReachesTopLayer` gets a Chrome case (today Chrome only re-inverts the button and the in-page iframes).
- The SVG engine's colours differ visibly from `invert(100%) hue-rotate(180deg)` on a 1Password control: use its own
  reverse filter value there.
