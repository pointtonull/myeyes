/**
 * MyEyes!: what the OSD says about "look at a photo" (adr/0019). The page itself says it, not the background
 * (utils/osd-message): it is the page that knows whether the mode armed, and the content script cannot import
 * osd-message, which drags the settings defaults and the theme names with it. Pure, so the copy is unit-tested.
 */
import type {OSDMessage} from './osd-message';

/**
 * The mode is armed: the next tap on a dimmed photo shows it as it is. The OSD is up for a moment only, and the
 * mode lapses on its own a while later (inject/hover-reveal ARMED_MS).
 */
export function lookAtPhotoOSD(): OSDMessage {
    return {title: 'Look at a photo', note: 'Tap a dimmed photo to see it as it is', icon: 'enabled'};
}

/** The page is not one MyEyes is running on, so nothing there is dimmed and the mode did not arm. */
export function nothingToLookAtOSD(): OSDMessage {
    return {title: 'Nothing to look at', note: 'MyEyes is not darkening this page', icon: 'disabled'};
}
