import {m} from 'malevic';

import type {ViewProps} from '../../../definitions';
import {canReport, reportIssueURL} from '../../../utils/report-issue';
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
        ? 'Report this page: opens a public GitHub issue, filled in, for you to send'
        : 'Only ordinary web pages can be reported';

    function report() {
        const url = reportIssueURL(settings, activeTab, {
            version: chrome.runtime.getManifest().version,
            debug: __DEBUG__,
            userAgent: navigator.userAgent,
        });
        if (url) {
            chrome.tabs.create({url});
            window.close();
        }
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
