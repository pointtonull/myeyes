import {m} from 'malevic';

import type {ViewProps} from '../../../definitions';
import {isFirefox} from '../../../utils/platform';
import {REPORT_DATA, canReport, consentFrom, reportIssueURL} from '../../../utils/report-issue';
import type {ReportConsent} from '../../../utils/report-issue';
import {ReportIcon} from '../../icons';

declare const __DEBUG__: boolean;

/**
 * The flag opposite the gear: one click opens a GitHub issue about the current
 * page, already filled in (utils/report-issue); the user sends it there.
 */
export function ReportButton(props: ViewProps) {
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

    function report() {
        if (!isFirefox) {
            open({address: true, details: true});
            return;
        }
        // Firefox asks once, and only when asked straight from a click: nothing
        // may come before this. Whatever the answer, the form opens.
        const permissions = chrome.permissions as any;
        permissions.request({data_collection: REPORT_DATA}, () => {
            permissions.getAll((all: {data_collection?: string[]}) => open(consentFrom(all.data_collection)));
        });
    }

    return (
        <button
            class="m-header__side m-header__report"
            disabled={!enabled}
            title={title}
            aria-label={title}
            onclick={report}
        >
            <ReportIcon />
        </button>
    );
}
