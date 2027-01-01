/**
 * MyEyes!: the report page. It shows everything a report carries before any of it
 * leaves the browser, and sends it only on a press: privately to the author, or as
 * a public GitHub issue (adr/0013).
 */
import {m} from 'malevic';
import {sync} from 'malevic/dom';

import {REPORT_ENDPOINT} from '../../utils/links';
import {isFirefox} from '../../utils/platform';
import {
    NOTE_MAX_LENGTH, REPORT_DRAFT_KEY, consentFrom, dataToSend, reportIssueURL, reportPayload,
} from '../../utils/report-issue';
import type {ReportChoice, ReportConsent, ReportDraft} from '../../utils/report-issue';
import {submitReport} from '../../utils/send-report';
import type {Outcome} from '../../utils/send-report';

type Status = 'editing' | 'asking' | 'sending' | Outcome;

const STATUS_TEXT: Record<Status, string> = {
    editing: '',
    asking: 'Waiting for your answer to Firefox’s question…',
    sending: 'Sending…',
    sent: 'Sent. Thank you! 💜',
    refused: 'Not sent: Firefox did not allow it. Untick what you would rather keep and press again.',
    failed: 'Not sent: the receiver did not take it. Try again, or open a GitHub issue instead.',
};

let draft: ReportDraft | null = null;
let status: Status = 'editing';

function field<T extends HTMLElement>(name: string): T | null {
    return document.querySelector<T>(`[name="${name}"]`);
}

function isTicked(name: string): boolean {
    return Boolean(field<HTMLInputElement>(name)?.checked);
}

function choice(): ReportChoice {
    return {screenshot: isTicked('screenshot'), styles: isTicked('styles'), details: isTicked('details')};
}

function note(): string {
    return field<HTMLTextAreaElement>('note')?.value || '';
}

/**
 * Firefox asks once per kind of data, and only when asked straight from a click or
 * a key press: nothing may come before this. In Chrome the press is the yes, to
 * what the page shows.
 */
function ask(data: string[]): Promise<boolean> {
    if (!isFirefox) {
        return Promise.resolve(true);
    }
    return new Promise((resolve) => {
        (chrome.permissions as any).request({data_collection: data}, (granted: boolean) => resolve(Boolean(granted)));
    });
}

function granted(): Promise<ReportConsent> {
    return new Promise((resolve) => {
        (chrome.permissions as any).getAll((all: {data_collection?: string[]}) => resolve(consentFrom(all.data_collection)));
    });
}

function pngBlob(dataURL: string): Blob {
    const bytes = atob(dataURL.slice(dataURL.indexOf(',') + 1));
    return new Blob([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], {type: 'image/png'});
}

/** Call it from the click itself: the clipboard takes a write only then. */
function copyImage(dataURL: string, allowed: Promise<boolean>): Promise<boolean> {
    const image = allowed.then((yes) => {
        if (!yes) {
            throw new Error('not allowed');
        }
        return pngBlob(dataURL);
    });
    // handled by the write below, when there is one
    image.catch(() => {});
    try {
        return navigator.clipboard.write([new ClipboardItem({'image/png': image})]).then(() => true, () => false);
    } catch (err) {
        return Promise.resolve(false);
    }
}

function setStatus(next: Status) {
    status = next;
    render();
}

/**
 * The receiver has the report: the page is replaced by the thank-you page. `replace`,
 * so Back does not return to a form whose draft is gone; nothing of the report goes
 * to the next page either.
 */
function finish(outcome: Status) {
    setStatus(outcome);
    if (outcome === 'sent') {
        location.replace('../thanks/index.html');
    }
}

/** A second press while one is under way would send it twice. */
function isUnderWay(): boolean {
    return status === 'asking' || status === 'sending' || status === 'sent';
}

function send() {
    if (isUnderWay()) {
        return;
    }
    const chosen = choice();
    const words = note();
    const allowed = ask(dataToSend(chosen));
    setStatus('asking');
    submitReport(allowed, REPORT_ENDPOINT, reportPayload(draft!, chosen, words), () => setStatus('sending'))
        .then(finish);
}

/** The public route. The form opens whatever Firefox is told, without what it may not carry. */
function openIssue() {
    const chosen = choice();
    const words = note();
    const report = draft!;
    // the screenshot is not sent from here: it only goes to the clipboard
    const consented = isFirefox
        ? ask(dataToSend({...chosen, screenshot: false})).then(granted)
        : Promise.resolve<ReportConsent>({address: true, details: true, page: true});
    const copied = chosen.screenshot && report.screenshot
        ? copyImage(report.screenshot, consented.then(({address}) => address))
        : Promise.resolve(false);
    Promise.all([consented, copied]).then(([consent, copied]) => {
        chrome.tabs.create({url: reportIssueURL(report, {
            consent: {...consent, details: consent.details && chosen.details},
            note: words,
            styles: chosen.styles ? report.styles : null,
            copied,
        })});
    });
}

function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && draft) {
        e.preventDefault();
        REPORT_ENDPOINT ? send() : openIssue();
    }
}

/** The style list's section titles ("Still light:") are its lines that are not indented. */
function styleLines(list: string) {
    return list.split('\n').map((line) => line.startsWith(' ')
        ? `${line}\n`
        : <strong class="report__heading">{line}</strong>);
}

interface PartProps {
    name: string;
    label: string;
}

function Part({name, label}: PartProps, ...children: any[]) {
    return (
        <section class="report__part">
            <label class="report__toggle">
                <input type="checkbox" name={name} oncreate={(node: Element) => (node as HTMLInputElement).checked = true} />
                {label}
            </label>
            {...children}
        </section>
    );
}

function Page() {
    if (!draft) {
        return (
            <main class="report">
                <h1>Report this page</h1>
                <p>This report is gone. Go back to the page and press the report button again.</p>
            </main>
        );
    }
    const byMail = Boolean(REPORT_ENDPOINT);
    return (
        <main class="report">
            <h1>Report this page</h1>
            <p class="report__intro">
                Nothing has been sent yet. This is everything that would go
                {byMail ? ' to the author of MyEyes!, privately.' : ' into a public GitHub issue.'}
            </p>

            <label class="report__label" for="note">What looks wrong?</label>
            <textarea
                id="note"
                name="note"
                maxlength={NOTE_MAX_LENGTH}
                rows="4"
                placeholder="The menu stayed white…"
                oncreate={(node: Element) => (node as HTMLElement).focus()}
            ></textarea>

            <p>Site: <code>{draft.address}</code></p>

            {draft.screenshot ? (
                <Part name="screenshot" label="Screenshot">
                    <p class="report__hint">The text is made up and the pictures are blurred. Small icons and logos are not: look before you send.</p>
                    <img class="report__shot" src={draft.screenshot} alt="The page with its text made up" />
                </Part>
            ) : (
                <p class="report__hint">No screenshot could be made of this page.</p>
            )}

            {draft.styles ? (
                <Part name="styles" label="What may be wrong, as MyEyes! sees it">
                    <pre class="report__list">{styleLines(draft.styles)}</pre>
                </Part>
            ) : null}

            <Part name="details" label="Your settings for this site, the MyEyes! version and your browser">
                <ul class="report__list">
                    {draft.details.map((line) => <li>{line}</li>)}
                </ul>
            </Part>

            <footer class="report__bar">
                <div class="report__buttons">
                    {byMail ? (
                        <button class="report__send" disabled={isUnderWay()} onclick={send}>
                            Send to the author
                        </button>
                    ) : null}
                    <button class={byMail ? 'report__issue' : 'report__send'} onclick={openIssue}>
                        Open a public GitHub issue{byMail ? ' instead' : ''}
                    </button>
                    <span class="report__status" role="status" aria-live="polite">{STATUS_TEXT[status]}</span>
                </div>
                <p class="report__hint">
                    {byMail ? 'Send goes through Google, to the author’s mail. ' : ''}
                    GitHub gets the text as its page opens; you paste the screenshot and press its button. ⌘↵ or Ctrl+Enter does the first button.
                </p>
            </footer>
        </main>
    );
}

function render() {
    sync(document.body, <body><Page /></body>);
}

/** The draft is read once: nothing of it stays in storage. */
chrome.storage.local.get(REPORT_DRAFT_KEY, (items: {[key: string]: any}) => {
    draft = items[REPORT_DRAFT_KEY] || null;
    chrome.storage.local.remove(REPORT_DRAFT_KEY);
    document.addEventListener('keydown', onKeyDown);
    render();
});
