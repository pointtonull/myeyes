# 0019. Looking at a dimmed photo on a phone: one deliberate tap, not a hold

Status: accepted for the route, trigger taken by the author (2026-12-26). Carlos chose the route, "floating button
only". He left the trigger unmarked, so the armed one-shot tap below is the author's pick and he can change it. His note
on the form, "maybe an option not to dim photos", became decision 5 (an options-page control, off by default on a
phone). Nothing here was run on a phone.

## Context

MyEyes! dims photos (adr/0005) and shows one as it is while the pointer rests on it for 350 ms, or Tab focus lands
on it (`inject/hover-reveal.ts`: the innermost photo only, never one that covers most of the viewport, hidden again
at once on leaving). A phone has no pointer to rest, so the trick has no trigger there. The Firefox manifest
already declares Firefox for Android (`gecko_android.strict_min_version` 142), and installs there come from AMO.

What touch does today, read from the code and the Pointer Events rules, **not run on a phone**:

- A finger going down fires `pointerover` (touch pointers do), so the 350 ms timer starts. Lifting fires `pointerout`
  with no `relatedTarget`, which hides at once. A pan fires `pointercancel` and a `pointerout`, which hides too.
- A tap (under 350 ms) reveals nothing, and a tap never matches `:focus-visible`.
- So a finger held still on a dimmed photo probably reveals it until the lift, with the finger covering it, and
  Firefox for Android's long-press menu (Save image, Open in new tab) probably comes up at about half a second.
  Neither is known.

What any touch design has to live with:

- A tap on a photo inside a link opens the link, so a plain tap cannot also mean "show me".
- A long press already belongs to the browser's image and link menu. Blocking it on dimmed photos takes away Save
  image and Open in new tab on exactly the photos the user may want them for.
- A double tap zooms. A pinch is how people already look closer, but zoom is not intent to see the photo.
- Revealing on scroll, or on a photo resting in view, would flash a bright photo with no intent, which is what this
  add-on exists to stop (adr/0005's photophobia guards).
- Desktop hover must behave exactly as it does.

Where an action can live on Firefox for Android: an add-on has no toolbar button, keyboard shortcut or context menu
there. Its popup is in the browser menu under Add-ons, two taps away. The only one-tap place is a small button drawn
on the page by a content script. A companion experiment (a separate, unpublished add-on of ours) drew such a button
on real pages on a phone on 2026-12-26: it opens a panel on a tap and snaps to a side edge. Whether another add-on's
`runtime.sendMessage(id, ...)` reaches a `runtime.onMessageExternal` listener on Android is not checked.

Carlos's voice note of 2026-12-26, word for word as transcribed: "in my eyes else probably we can use the overlay and we
are researching in the spike". The reading used here is that "the overlay" is that on-page button and "the spike" the
companion experiment; this is an interpretation he has not confirmed. (In MyEyes! "overlay" also names the dimming
box-shadow on background images, which is not what the note is about.)

## Decision (proposed)

1. **The mobile reveal is an action, "Look at a photo".** It arms a one-shot mode in the page. The next tap on a
   dimmed photo reveals that one photo, with the same candidate rules as hover (innermost, never page-sized), and
   that tap is swallowed so a link around it does not open. A tap on anything else disarms and passes through as
   normal. The revealed photo is hidden again by the next tap anywhere, any scroll, or the page being hidden. Never
   more than one photo at a time, never on a timer alone.
2. **No hold gesture, no page-wide "show photos" switch, no reveal from scrolling or dwelling.** A hold collides with
   the long-press menu and hides under the finger; a page-wide switch can flash a whole grid at once; the other two
   have no intent behind them.
3. **Route: the on-page button of the companion add-on only (Carlos's choice).** MyEyes! gets no popup entry and draws
   no button of its own, so a page does not get a pile of buttons. The call is a message: the button's add-on sends
   `runtime.sendMessage(myeyesId, {action: 'look-at-photo'})`; MyEyes!'s background answers only a listed sender id
   and only known actions (any installed add-on can send), and passes it to the tab's content script.
4. `hover-reveal.ts` stays as it is for touch pointers until the phone run says what a held finger does. If that
   already works well enough, this ADR is revised.
5. **A fresh install on a phone does not tame images (Carlos, 2026-12-26: "options page, but let's make it the default
   in mobile").** `tameImages` (adr/0005's photo dimming and diagram inversion, one switch) gets a control on the
   options page's General tab, "Tame bright images", and its default is `!isMobile` (`defaults.ts`). Without a way to
   look at a dimmed photo, a phone would otherwise have photos it can never see. A saved value is never touched, so
   only a fresh install, or a stored value that is absent, takes the new default.
   - The switch is both things at once: turning it off also stops the inversion of white diagrams and logos. Splitting
     "photos" from "diagrams" is not done; it would be a second setting for one phone.
   - `isMobile` (`utils/platform.ts`) is the user agent's `Mobile` token. Firefox for Android on a tablet says
     `Tablet`, so a tablet keeps the desktop default (images tamed) and can turn it off in the options.
6. **The page's side, as built (2026-12-28, the author's picks).** `inject/hover-reveal.ts` holds the mode as a third
   reveal source next to hover and focus (`armLookAtPhoto()`), and the content script arms it on a
   `bg-cs-look-at-photo` message (`MessageTypeBGtoCS.LOOK_AT_PHOTO`), sent to every frame of the tab, not to one script.
   - A tap is a `click` in the capture phase, so a pan, a pinch and a long press are not taps. The tap on a photo is
     stopped there (`preventDefault` and `stopImmediatePropagation`): no link opens, no click handler runs. The page's own
     `pointerdown`, `pointerup` and `touchend` handlers still see it. If a lightbox opens from one of those, swallowing
     them too is the next step.
   - Which photo a tap means: the one it hit or sits in, one the tap cannot hit (`pointer-events: none`, found by where
     the tap is, as for hover), else one under a layer of its own card (`document.elementsFromPoint`: a stretched link, a
     caption box, a layer against saving). "Of its own card" is a shared parent that is not the body and not page-sized,
     so a dialog over the page does not reveal a photo far below it. A tap on a control (`button`, form control,
     `label`, `summary`, `[role=button]`) keeps its tap whatever lies under it: a wishlist heart on a product photo is
     not "look at it". Hover is unchanged.
   - The tap that hides the photo goes on to the page as any tap does, so a tap on the photo itself, inside a link,
     hides it and opens the link. Any `scroll`, of the page or of anything in it, and the page going to the background,
     hide it. That also covers scrolls the page makes by itself (an auto-advancing carousel, scroll anchoring while ads
     load), so on a busy page a revealed photo may drop back early. A pinch makes no `click`, so it should not hide the
     photo and looking closer should work, but panning a zoomed page past the layout viewport scrolls the document and
     would hide it: expected, not observed.
   - **The message goes to every frame of the tab, so an iframe the tap did not land in stays armed** until its own
     30 s lapse. A later tap on a photo in that frame would reveal a second photo and swallow that tap, which breaks
     "never more than one". The sender (the `onMessageExternal` task) must send to the tab with no `scriptId` and no
     `frameId`; a per-frame disarm is the next step if ad frames make this show.
   - **Where the armed state shows: the OSD pill (top frame), "Look at a photo, tap a dimmed photo to see it as it
     is".** It is up for a moment only, so the armed mode lapses after 30 s (`ARMED_MS`, a choice, not a measured value)
     rather than stay armed with nothing on screen to say so. A page MyEyes! is not running on says "Nothing to look at"
     and does not arm. A cue that stays on the photos while armed is the next step if 30 s of nothing is not enough.

## Consequences

- Looking at one photo takes three taps (button, action, photo) against none with a pointer. That is the price of
  never revealing by accident.
- **Until the companion add-on is published, a public MyEyes! user on Android has no way to look at a dimmed photo.**
  This was named in the question Carlos answered, and he chose the route anyway. Decision 5 softens it on a phone: a
  fresh install there is not dimmed in the first place, so there is nothing to look at. Someone who turns taming on
  there is in the same place until the companion add-on exists.
- The first tap on a photo while armed is taken away from the page once; the armed state is shown by the OSD in the
  page (decision 6), not on the button. The companion add-on's button could show it too, but would have to be told.
- The receiver is new attack surface: the sender allowlist and the closed list of actions are part of the change,
  not an extra. No new permission is expected (`onMessageExternal` needs none).

## Revisit when

- A phone user wants dimmed photos but not the bright diagrams, or the other way round: `tameImages` is one switch for
  both, and a second one is the next step.
- A tablet should start untamed too: `isMobile` would need to read `Tablet` as well, which also changes the
  Edge-mobile automation default that uses it.
- The phone run shows a held finger reveals a photo cleanly, or that the long-press menu always wins. Either changes
  decision 4, and possibly the whole shape.
- `onMessageExternal` does not fire on Android: then the route has to change (MyEyes!'s popup, or its own button).
- Three taps is too many in use: a per-tab "photos at full brightness" switch is the next step, with its flash risk
  written down first.
- Carlos wants the long-press menu kept and a hold as well: possible only if the hold is shorter than the menu delay.

## Evidence

Code reading only, 2026-12-26: `src/inject/hover-reveal.ts` (`onPointerOver`, `onPointerOut`, `INTENT_MS`,
`isKeyboardFocus`), `src/utils/image-triage.ts` (the `REVEAL_ATTR` rule) and `src/manifest-firefox.json`
(`gecko_android`). `adb devices` listed no phone during this session, so no touch event of any kind was observed.

Decision 5, 2026-12-26, in a throwaway headless Firefox with a Firefox for Android user agent
(`tools/triage_live_check.py --mobile`, fresh profile): the theme ran (`dynamic`, dark), no triage sheet was added and
no image got a verdict. The same run without `--mobile` inverted the control and added the sheet. The General tab of the
options page, opened in a real Firefox with the debug build, shows "Tame bright images" and its description. That is
an emulated user agent on desktop Firefox, not a phone.

Decision 6, 2026-12-28: `tests/inject/hover-reveal.tests.ts`, 20 cases in a throwaway headless Firefox 162 (karma), with
dispatched `click`, `scroll` and `visibilitychange` events: reveal and swallow on the armed tap, one photo only, hide on
the next tap and on any scroll, disarm on another tap, the 30 s lapse, a photo the finger cannot hit, a photo under a
stretched link of its card, a button over a photo and a dialog over the page left their tap, a page-sized photo left
alone, hover and look independent. Removing `stopImmediatePropagation` made two of them fail, and the stretched-link
case failed until `photoUnder` was added. Dispatched events
are not a finger: what a real tap, a pinch and a scroll fire on Firefox for Android is not run. The message arriving
from the background is not built yet (the `onMessageExternal` task), so nothing sends `bg-cs-look-at-photo` today.
