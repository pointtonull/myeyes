import {m} from 'malevic';
import {getContext} from 'malevic/dom';

import type {ViewProps} from '../../../definitions';
import {REPORT_DRAFT_KEY, canReport, draftReport} from '../../../utils/report-issue';
import {ReportIcon} from '../../icons';

import {takeFromPage} from './report-shot';

declare const __DEBUG__: boolean;

/**
 * The flag button at the bottom of the main pane: drafts a report about the current
 * page and opens the report page (ui/report) with it. Nothing leaves the browser
 * here; the user reads the report there and sends it, or does not (adr/0013).
 */
export function ReportButton(props: ViewProps) {
    const store = getContext().store as {busy?: boolean};
    const {settings, activeTab} = props.data;
    const enabled = canReport(activeTab);
    const title = enabled
        ? 'Report this page: shows you the report, with a screenshot whose text is made up, before anything is sent'
        : 'Only ordinary web pages can be reported';

    async function report() {
        const draft = draftReport(settings, activeTab, {
            version: chrome.runtime.getManifest().version,
            debug: __DEBUG__,
            userAgent: navigator.userAgent,
        });
        if (!draft || store.busy) {
            return;
        }
        store.busy = true;
        const taken = await takeFromPage(activeTab.id!);
        chrome.storage.local.set({[REPORT_DRAFT_KEY]: {...draft, ...taken}}, () => {
            chrome.tabs.create({url: chrome.runtime.getURL('/ui/report/index.html')});
            window.close();
        });
    }

    return (
        <button
            class="me-report"
            disabled={!enabled}
            title={title}
            onclick={report}
        >
            <ReportIcon />
            This page is broken! Help! 😖
        </button>
    );
}
