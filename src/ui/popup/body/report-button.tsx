import {m} from 'malevic';
import {getContext} from 'malevic/dom';

import type {ViewProps} from '../../../definitions';
import {isFirefox} from '../../../utils/platform';
import {REPORT_DATA, canReport, consentFrom, reportIssueURL, reportedAddress} from '../../../utils/report-issue';
import type {ReportConsent} from '../../../utils/report-issue';
import {Overlay} from '../../controls';
import {ReportIcon} from '../../icons';

declare const __DEBUG__: boolean;

interface ConsentProps {
    address: string;
    onAnswer: (consent: ReportConsent) => void;
    onCancel: () => void;
}

/**
 * Chrome has no data consent prompt of its own, and the Web Store's user data policy
 * wants the disclosure and the yes inside the extension before anything is sent
 * (adr/0010). Asked on every press, so there is no stored answer to take back.
 * Esc or a click outside sends nothing.
 */
function ReportConsentDialog(props: ConsentProps) {
    function onKeyDown(e: KeyboardEvent) {
        if (e.key === 'Escape') {
            e.preventDefault();
            props.onCancel();
        }
    }

    return (
        <Overlay.Portal onOuterClick={props.onCancel}>
            <div
                class="report-consent"
                role="dialog"
                aria-modal="true"
                aria-labelledby="report-consent-title"
                tabindex="-1"
                onkeydown={onKeyDown}
                // Overlay takes any click that reaches it as an outside one
                onclick={(e: Event) => e.stopPropagation()}
                // the dialog, not a button: a second Enter on the flag must not agree
                oncreate={(node: Element) => (node as HTMLElement).focus()}
            >
                <h2 class="report-consent__title" id="report-consent-title">Report this page?</h2>
                <p>To get it fixed, a new issue opens on GitHub (pointtonull/myeyes), filled in with:</p>
                <ul>
                    <li>the site, without the page's path: <code>{props.address}</code></li>
                    <li>your MyEyes! settings for it, and what MyEyes! found there</li>
                    <li>the MyEyes! version and your browser's user agent</li>
                </ul>
                <p>GitHub receives this as the page opens. It is published only if you press GitHub's button.</p>
                <div class="report-consent__buttons">
                    <button class="report-consent__allow" onclick={() => props.onAnswer({address: true, details: true})}>
                        Allow and open
                    </button>
                    <button class="report-consent__without" onclick={() => props.onAnswer({address: false, details: false})}>
                        Open without these
                    </button>
                </div>
            </div>
        </Overlay.Portal>
    );
}

/**
 * The flag opposite the gear: a GitHub issue about the current page, already filled
 * in (utils/report-issue), after the user's consent; the user sends it there.
 */
export function ReportButton(props: ViewProps) {
    const context = getContext();
    const store = context.store as {asking?: boolean};
    const {settings, activeTab} = props.data;
    const enabled = canReport(activeTab);
    const title = enabled
        ? 'Report this page: opens a public GitHub issue with its site and your settings, for you to send'
        : 'Only ordinary web pages can be reported';

    function open(consent: ReportConsent) {
        const url = reportIssueURL(settings, activeTab, {
            version: chrome.runtime.getManifest().version,
            debug: __DEBUG__,
            userAgent: navigator.userAgent,
        }, consent);
        if (url) {
            chrome.tabs.create({url});
            window.close();
        }
    }

    function setAsking(asking: boolean) {
        store.asking = asking;
        context.refresh();
    }

    function answer(consent: ReportConsent) {
        setAsking(false);
        open(consent);
    }

    function report() {
        if (!isFirefox) {
            setAsking(true);
            return;
        }
        // Firefox asks once, and only when asked straight from a click: nothing
        // may come before this. Whatever the answer, the form opens.
        const permissions = chrome.permissions as any;
        permissions.request({data_collection: REPORT_DATA}, () => {
            permissions.getAll((all: {data_collection?: string[]}) => open(consentFrom(all.data_collection)));
        });
    }

    // one element whether or not the dialog is there: as two siblings of the
    // header, Malevic moves the button past the gear when the dialog goes away
    return (
        <span class="report-flag">
            <button
                class="m-header__side m-header__report"
                disabled={!enabled}
                title={title}
                aria-label={title}
                onclick={report}
            >
                <ReportIcon />
            </button>
            {store.asking && enabled ? (
                <ReportConsentDialog
                    address={reportedAddress(activeTab.url)!}
                    onAnswer={answer}
                    onCancel={() => setAsking(false)}
                />
            ) : null}
        </span>
    );
}
