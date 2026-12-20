/* tools/redaction_check.py: the content script, around the real mapping module. */
import {collectRedactionMap} from './inject/redaction-map';

chrome.runtime.onMessage.addListener((message, _, sendResponse) => {
    if (message.type === 'ui-cs-redaction-map') {
        sendResponse(collectRedactionMap());
    }
});

const report = () => setTimeout(() => {
    const start = performance.now();
    const map = collectRedactionMap();
    chrome.runtime.sendMessage({
        ready: location.search,
        mapMs: Math.round(performance.now() - start),
        texts: map?.texts.length,
        pictures: map?.pictures.length,
        bars: map && map.width - map.clientWidth,
    });
}, 700);

// an idle-time script can come after the load event
document.readyState === 'complete' ? report() : window.addEventListener('load', report);
