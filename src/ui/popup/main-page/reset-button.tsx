import {m} from 'malevic';
import {getContext} from 'malevic/dom';

import type {ViewProps} from '../../../definitions';
import {canResetSite, hasBuiltInSiteTheme, resetSite} from '../../../utils/named-themes';
import {getURLHostOrProtocol} from '../../../utils/url';

import {KitIcon} from './kit-icon';

// How long the first click keeps the button armed for the confirming second click.
const ARMED_MS = 3000;

interface ResetStore {
    armed?: boolean;
    timer?: ReturnType<typeof setTimeout>;
}

/**
 * Square button at the end of the sliders row (popup-mockup.png): a clean
 * slate for the current site — its tweaks (parked ones too), engine pick and
 * saved theme go; it follows the default again, or goes back to its built-in
 * theme (Filter+ for Google Docs and Sheets; utils/named-themes resetSite). The only way, besides the Theme menu's Revert, to discard
 * tweaks, so it takes two clicks: the first arms it ("Sure?"), the second
 * within 3 s resets.
 */
export function ResetButton(props: ViewProps) {
    const context = getContext();
    const store: ResetStore = context.store;
    const {settings, activeTab} = props.data;
    const url = activeTab.url;
    const host = url ? getURLHostOrProtocol(url) : '';
    const enabled = Boolean(url) && canResetSite(settings, url);
    const armed = enabled && Boolean(store.armed);

    function disarm() {
        store.timer && clearTimeout(store.timer);
        store.armed = false;
    }

    function onclick() {
        if (!enabled) {
            return;
        }
        if (!armed) {
            store.armed = true;
            store.timer = setTimeout(() => {
                store.armed = false;
                context.refresh();
            }, ARMED_MS);
            context.refresh();
            return;
        }
        disarm();
        props.actions.changeSettings(resetSite(settings, url));
    }

    const builtIn = Boolean(url) && hasBuiltInSiteTheme(url);
    const title = !enabled
        ? `${host || 'This page'} already ${builtIn ? 'uses its built-in theme' : 'follows the default'}`
        : armed
            ? `Click again to reset ${host}`
            : `Reset ${host}: drop its tweaks and ${builtIn ? 'go back to its built-in theme' : 'follow the default'}`;

    return (
        <button
            class={{'me-reset': true, 'me-reset--armed': armed}}
            disabled={!enabled}
            title={title}
            aria-label={title}
            onclick={onclick}
        >
            <KitIcon name="reset" />
            <span class="me-reset__label">{armed ? 'Sure?' : 'Reset'}</span>
        </button>
    );
}
