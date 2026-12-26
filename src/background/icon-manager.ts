import {isNonPersistent} from '../utils/platform';
import type {ToolbarIconState} from '../utils/toolbar-icon';

declare const __THUNDERBIRD__: boolean;

interface IconState {
    badgeText: string;
    state: ToolbarIconState;
}

interface IconOptions {
    state?: ToolbarIconState;
    tabId?: number;
}

// MyEyes!: the toolbar icon has four states (utils/toolbar-icon says which a
// page gets). Art: brand/toolbar-icons, rendered by tools/gen_icons.py.
const ICON_SIZES = [16, 24, 32, 48];

function iconPaths(state: ToolbarIconState): {[size: number]: string} {
    return Object.fromEntries(ICON_SIZES.map((size) => [size, `../icons/me_${state}_${size}.png`]));
}

export default class IconManager {
    /**
     * What the manifest's default_icon shows: MyEyes on, nothing to convert. Any
     * other global state needs the background running at browser startup to
     * restore it (see handleUpdate).
     */
    static readonly DEFAULT_STATE: ToolbarIconState = 'already_dark';

    private static readonly iconState: IconState = {
        badgeText: '',
        state: IconManager.DEFAULT_STATE,
    };

    /** The icon for tabs without one of their own: MyEyes on, or switched off. */
    static get globalState(): ToolbarIconState {
        return IconManager.iconState.state;
    }

    private static onStartup() {
        /**
         * This empty listener invokes extension background if extension has non-default
         * icon or badge. It is empty because all icon customizations will be initiated by
         * Extension class.
         * TODO: eventually, avoid running the whole Extension class on startup.
         */
    }

    /**
     * This method registers onStartup listener only if we are in non-persistent world and
     * icon is in non-default configuration.
     */
    private static handleUpdate() {
        if (!isNonPersistent) {
            return;
        }
        if (IconManager.iconState.badgeText !== '' || IconManager.iconState.state !== IconManager.DEFAULT_STATE) {
            chrome.runtime.onStartup.addListener(IconManager.onStartup);
        } else {
            chrome.runtime.onStartup.removeListener(IconManager.onStartup);
        }
    }

    static setIcon({state = this.iconState.state, tabId}: IconOptions): void {
        if (__THUNDERBIRD__ || !chrome.browserAction.setIcon) {
            // Fix for Firefox Android and Thunderbird.
            return;
        }
        const path = iconPaths(state);

        // MyEyes!: per-tab icons are back on (upstream had disabled them), so
        // the toolbar shows what MyEyes is doing on the tab you're on. The
        // tab may close before this lands: read lastError to swallow that.
        if (tabId) {
            chrome.browserAction.setIcon({tabId, path}, () => void chrome.runtime.lastError);
            return;
        }

        this.iconState.state = state;
        chrome.browserAction.setIcon({path});
        IconManager.handleUpdate();
    }

    static showBadge(text: string): void {
        IconManager.iconState.badgeText = text;
        chrome.browserAction.setBadgeBackgroundColor({color: '#e96c4c'});
        chrome.browserAction.setBadgeText({text});
        IconManager.handleUpdate();
    }

    /**
     * MyEyes!: a short-lived per-tab badge confirming a keyboard command,
     * for pages where the on-screen confirmation can't be shown.
     */
    static flashBadge(tabId: number, text: string, ms = 1500): void {
        if (__THUNDERBIRD__ || !chrome.browserAction.setBadgeText) {
            return;
        }
        const swallow = () => void chrome.runtime.lastError;
        chrome.browserAction.setBadgeBackgroundColor({tabId, color: '#9860f5'}, swallow);
        chrome.browserAction.setBadgeText({tabId, text}, swallow);
        setTimeout(() => chrome.browserAction.setBadgeText({tabId, text: ''}, swallow), ms);
    }

    static hideBadge(): void {
        IconManager.iconState.badgeText = '';
        chrome.browserAction.setBadgeText({text: ''});
        IconManager.handleUpdate();
    }
}
