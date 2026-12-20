/**
 * MyEyes!: posts a report to the receiver (tools/report-receiver, adr/0013).
 */
import type {ReportPayload} from './report-issue';

const TIMEOUT_MS = 30000;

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
