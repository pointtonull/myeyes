/**
 * MyEyes!: the thank-you page. The report page replaces itself with this one once the
 * receiver has said it has the report (adr/0013), so it is plain that the send worked.
 * It carries nothing of the report, and it stays out of the history, so Back does not
 * return to a form whose draft is gone.
 */
import {m} from 'malevic';
import {sync} from 'malevic/dom';

const MASCOT = '../assets/images/myeyes-mascot.png';

/** Closes this tab; a tab the add-on opened is closed through `tabs`, which `window.close` may not be allowed to. */
function close() {
    chrome.tabs.getCurrent((tab) => {
        if (tab?.id !== undefined) {
            chrome.tabs.remove(tab.id);
        } else {
            window.close();
        }
    });
}

function onKeyDown(e: KeyboardEvent) {
    // preventDefault also keeps a focused Close button from clicking a second time
    if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        close();
    }
}

function Page() {
    return (
        <main class="thanks">
            <img class="thanks__mascot" src={MASCOT} alt="" draggable="false" />
            <h1>Thank you! 💜</h1>
            <p class="thanks__lead" role="status">Your report reached the author of MyEyes!.</p>
            <p class="thanks__hint">
                It has no name or address on it, so there will be no reply. Reports like yours are how
                MyEyes! learns what still hurts.
            </p>
            <button class="thanks__close" onclick={close} oncreate={(node: Element) => (node as HTMLElement).focus()}>
                Close this tab
            </button>
            <p class="thanks__hint">Enter or Esc closes it too.</p>
        </main>
    );
}

document.addEventListener('keydown', onKeyDown);
sync(document.body, <body><Page /></body>);
