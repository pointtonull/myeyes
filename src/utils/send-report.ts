/**
 * MyEyes!: posts a report to the receiver (tools/report-receiver, adr/0013).
 */
import type {ReportPayload} from './report-issue';

const TIMEOUT_MS = 30000;

export type Outcome = 'sent' | 'refused' | 'failed';

/** Without a yes (Firefox's answer to the data it was asked about) nothing is posted. */
export async function submitReport(
    allowed: Promise<boolean>, endpoint: string, payload: ReportPayload, onSending: () => void,
): Promise<Outcome> {
    if (!await allowed) {
        return 'refused';
    }
    onSending();
    return sendReport(endpoint, payload).then(() => 'sent' as const, () => 'failed' as const);
}

/** Resolves only when the receiver says it has the report. */
export async function sendReport(endpoint: string, payload: ReportPayload): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            // Apps Script answers no CORS preflight, and this type needs none
            headers: {'Content-Type': 'text/plain;charset=utf-8'},
            body: JSON.stringify(payload),
            // no Google cookies: the report is not tied to anyone's account
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            signal: controller.signal,
        });
        const answer = await response.json();
        if (!response.ok || answer?.ok !== true) {
            throw new Error(answer?.error || `HTTP ${response.status}`);
        }
    } finally {
        clearTimeout(timer);
    }
}
