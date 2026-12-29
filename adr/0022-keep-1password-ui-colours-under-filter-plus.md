# 0022. Filter+ gives 1Password's own controls their colours back

Status: accepted (2026-12-29).

## Context

A report from vivastreet.co.uk's login (2026-12-27, site on Auto, Filter+) said: "the 1password helper went from grey
(original color) to white". The helper is the pill 1Password draws in a login field. 1Password picks its dark or light
artwork from `prefers-color-scheme`, which is dark in his Firefox (ADR 0006), so the pill is dark (`#141414`) and its
"Sign in" popover is dark. Filter+ puts `invert(100%) hue-rotate(180deg)` on `html`, which turns both light. The
dynamic theme does not touch them.

Measured in his Firefox 162 on that page: with only the `html` filter the pill came out light grey/white; a white
iframe in a top-layer popover came out black, so the page's filter reaches the top layer (1Password's popover is one).

Filter+ already re-inverts pictures and the `INVERT` fixes with an author rule. That cannot reach these controls:

- 1Password's hosts (`com-1password-button`, `-menu`, `-notification`, `-modal`, `-uso`) get `all: initial !important`
  from a user-origin stylesheet (`scripting.insertCSS({origin: 'USER'})`). A user-origin `!important` beats an author
  `!important`: measured, the host's computed `filter` stayed `none` with our rule on it.
- A filter on a host would not be safe anyway: it becomes the containing block of the `position: fixed` button inside
  it, and the host is a 0x0 box, so the button would move.

## Decision

- Under Filter+ only, `src/inject/extension-ui.ts` puts `#op-button, iframe { filter: <the pictures' reverse filter>
  !important }` in a `<style>` inside the shadow root of each 1Password host. The roots are closed;
  `shadowRootOf` (`openOrClosedShadowRoot` in Firefox, `chrome.dom` in Chrome) reaches them. Measured: the pill is dark
  again and its rect does not move; the re-inverted iframe in the top layer is back to its own colours.
- The hosts are made lazily (a field gets focus, a popover opens), so a `MutationObserver` on the document finds them
  as they come, and a second one on each root puts the rule back if the add-on clears the root.
- The engine's message decides: Filter+ (`ADD_CSS_FILTER`) starts it; the dynamic theme, the static theme, the legacy
  SVG filter, a clean-up and a page found dark by itself stop it and take the rules out.
- The reverse filter is `REVERSE_FILTER`, exported from `generators/css-filter.ts`, the value the pictures get.
- No permission changes.

## Alternatives

- Add the hosts to `INVERT` in `inversion-fixes.config`: an author rule, defeated by the user-origin sheet (above).
- Insert a user-origin stylesheet from the background: it would have the same host-level filter problem (the button
  moves), and needs the `scripting` permission.
- Tell Carlos's 1Password to use its light theme: the fix belongs in MyEyes!, and a light pill inverted would be dark
  on a page that is not.

## Revisit when

- Another add-on's injected controls (Bitwarden, Dashlane) are reported: each needs its hosts and leaf selectors added
  to `HOSTS` and `EXTENSION_UI_CSS`; a general rule for "anything an add-on injects" has no way to recognise it.
- 1Password renames its elements or the button's id: `tests/inject/extension-ui.tests.ts` uses the current ones, so
  only a look at the real page notices.
- The legacy SVG filter engine comes back to the popup: it is left out here (`url(#id)` does not resolve inside a shadow
  root, so it would need the embedded data URL).
