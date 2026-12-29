import type {DebugMessageBGtoCS, MessageBGtoCS, MessageCStoBG, MessageCStoUI, MessageUItoCS} from '../definitions';
import {lookAtPhotoOSD, nothingToLookAtOSD} from '../utils/look-at-photo-osd';
import {isSystemDarkModeEnabled, runColorSchemeChangeDetector, stopColorSchemeChangeDetector, emulateColorScheme} from '../utils/media-query';
import {DebugMessageTypeBGtoCS, MessageTypeBGtoCS, MessageTypeCStoBG, MessageTypeCStoUI, MessageTypeUItoCS} from '../utils/message';
import {isFirefox} from '../utils/platform';
import {generateUID} from '../utils/uid';

import {rememberDark, wasDarkLastVisit, writeEnabledForHost} from './cache';
import {looksDarkForNow, runDarkThemeDetector, stopDarkRecheck, stopDarkThemeDetector} from './detector';
import {createOrUpdateDynamicTheme, removeDynamicTheme, cleanDynamicThemeCache} from './dynamic-theme';
import {collectCSS} from './dynamic-theme/css-collection';
import {armLookAtPhoto, runHoverReveal, stopHoverReveal} from './hover-reveal';
import {runImageTriage, stopImageTriage} from './image-triage';
import {filterReachesTopLayer, runExtensionUi, stopExtensionUi} from './extension-ui';
import {handleOffenderRequest} from './offender';
import {collectRedactionMap} from './redaction-map';
import {removeSiteFixes, updateSiteFixes} from './site-fixes';
import {showOSD} from './osd';
import {createOrUpdateStyle, removeStyle} from './style';
import {collectStyleList} from './style-list';
import {createOrUpdateSVGFilter, removeSVGFilter} from './svg-filter';
import {logWarn, logInfoCollapsed} from './utils/log';

declare const __DEBUG__: boolean;
declare const __TEST__: boolean;

let unloaded = false;

let darkReaderDynamicThemeStateForTesting: 'loading' | 'ready' = 'loading';

declare const __CHROMIUM_MV2__: boolean;
declare const __CHROMIUM_MV3__: boolean;
declare const __THUNDERBIRD__: boolean;
declare const __FIREFOX_MV2__: boolean;

// Identifier for this particular script instance. It is used as an alternative to chrome.runtime.MessageSender.documentId
const scriptId = generateUID();

const CONNECTION_TIMEOUT = 1000;
const CONNECTION_RETRIES = 10;
let didConnect = false;
let connectionRetries = 0;
let connectionTimeoutId = 0;

function cleanup() {
    unloaded = true;
    stopConnectionRetry();
    removeEventListener('pagehide', onPageHide);
    removeEventListener('freeze', onFreeze);
    removeEventListener('resume', onResume);
    cleanDynamicThemeCache();
    stopImageTriage();
    stopHoverReveal();
    stopExtensionUi();
    removeSiteFixes();
    stopDarkThemeDetector();
    stopDarkRecheck();
    stopHold();
    stopColorSchemeChangeDetector();
}

// MyEyes!: images stay bright under every engine; triage inverts diagrams and dims bright photos
function updateImageTriage(enabled: boolean | undefined, engine: 'dynamic' | 'filter') {
    runHoverReveal(); // photos and overlaid backgrounds are shown as they are under a resting pointer
    if (enabled === false) {
        stopImageTriage();
    } else {
        runImageTriage(engine);
    }
}

// How often the first theme of a page that was dark at the last visit, held back waiting for the look
// (below), checks the page's own colours while the look cannot judge it yet (an empty shell). Those
// colours still read dark: keep waiting, the look comes with the content (at `load` at the latest). They
// do not: the theme goes on, as it would have at once before adr/0007. Short on purpose: the page has no
// flat fallback colour meanwhile, so this is the longest a page that turned light, or paints white until
// its script runs, can stay uncovered; a theme that goes on and comes off a dark page costs more than the
// wait does. A choice, not a measured value.
const HOLD_PEEK_MS = 300;
let holdTimer = 0;
// this document has had a theme message: a later one is a change of settings, not a first visit
let hadThemeMessage = false;

function stopHold() {
    if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = 0;
    }
}

/**
 * Puts the theme on the page (`apply`) and, when asked (`detect`), watches for the page being dark by
 * itself (`remove` takes the theme off again). MyEyes! (adr/0007): a page that was dark by itself at the
 * last visit (cache.ts) is looked at first, with the theme held back, so a page that is still dark is
 * not touched at all: no theme to take off again, no flat fallback colour (fallback.ts). A page that is
 * light after all gets the theme the moment the look says so. Only the first theme message of a
 * document is held, and never one for a page with detector hints, whose own detection decides (and
 * that is never remembered).
 */
function showTheme(apply: () => void, remove: () => void, detect: boolean, hints: Parameters<typeof runDarkThemeDetector>[1]) {
    stopHold();
    const first = !hadThemeMessage;
    hadThemeMessage = true;
    if (!detect) {
        apply();
        // e.g. the site was just set to Enabled: no pending re-check may undo that
        stopDarkThemeDetector();
        stopDarkRecheck();
        return;
    }
    const remembered = !(hints && hints.length > 0);
    const onDark = () => {
        stopHold();
        remove();
        stopImageTriage();
        stopHoverReveal();
        stopExtensionUi();
        if (remembered) {
            rememberDark(true);
        }
        onDarkThemeDetected();
    };
    if (!(first && remembered && wasDarkLastVisit())) {
        apply();
        runDarkThemeDetector((hasDarkTheme) => {
            if (hasDarkTheme) {
                onDark();
            } else if (remembered) {
                rememberDark(false);
            }
        }, hints, onPageTurnedLight);
        return;
    }
    let applied = false;
    const applyNow = () => {
        if (!applied) {
            applied = true;
            stopHold();
            apply();
        }
    };
    const peek = () => {
        holdTimer = 0;
        if (applied) {
            return;
        }
        if (looksDarkForNow()) {
            holdTimer = window.setTimeout(peek, HOLD_PEEK_MS);
        } else {
            applyNow();
        }
    };
    holdTimer = window.setTimeout(peek, HOLD_PEEK_MS);
    runDarkThemeDetector((hasDarkTheme) => {
        if (hasDarkTheme) {
            onDark();
        } else {
            rememberDark(false);
            applyNow();
        }
    }, hints, onPageTurnedLight);
}

function sendMessageForTesting(uuid: string) {
    document.dispatchEvent(new CustomEvent('test-message', {detail: uuid}));
}

function sendMessage(message: MessageCStoBG | MessageCStoUI): true | undefined {
    if (unloaded) {
        return;
    }
    const responseHandler = (response: MessageBGtoCS | 'unsupportedSender' | undefined) => {
        // Vivaldi bug workaround. See TabManager for details.
        if (response === 'unsupportedSender' || response?.type === MessageTypeBGtoCS.UNSUPPORTED_SENDER) {
            removeStyle();
            removeSVGFilter();
            removeDynamicTheme();
            cleanup();
        }
    };

    try {
        if (__CHROMIUM_MV3__) {
            const promise = chrome.runtime.sendMessage<MessageCStoBG | MessageCStoUI, MessageBGtoCS | 'unsupportedSender'>(message);
            promise.then(responseHandler).catch(cleanup);
        } else {
            chrome.runtime.sendMessage<MessageCStoBG | MessageCStoUI, 'unsupportedSender' | undefined>(message, responseHandler);
        }
    } catch (error: any) {
        /*
         * We get here if Background context is unreachable which occurs when:
         *  - extension was disabled
         *  - extension was uninstalled
         *  - extension was updated and this is the old instance of content script
         *
         * Any async operations can be ignored here, but sync ones should run to completion.
         *
         * Regular message passing errors are returned via rejected promise or runtime.lastError.
         */
        if (error.message === 'Extension context invalidated.') {
            console.log('MyEyes!: instance of old CS detected, cleaning up.');
            cleanup();
        } else {
            console.log('MyEyes!: unexpected error during message passing.');
        }
    }
}

function onMessage(
    message: MessageBGtoCS | MessageUItoCS | DebugMessageBGtoCS,
    _sender?: chrome.runtime.MessageSender,
    sendResponse?: (response: unknown) => void,
) {
    if (__DEBUG__ && message.type === DebugMessageTypeBGtoCS.RELOAD) {
        logWarn('Cleaning up before update');
        cleanup();
        return;
    }

    // asked by the popup for a report; answered at once
    if (message.type === MessageTypeUItoCS.REDACTION_MAP) {
        sendResponse!(collectRedactionMap());
        return;
    }
    if (message.type === MessageTypeUItoCS.STYLE_LIST) {
        sendResponse!(collectStyleList());
        return;
    }
    // adr/0019: sent to every frame of the tab, not to one script, so it comes before the scriptId check
    if (message.type === MessageTypeBGtoCS.LOOK_AT_PHOTO) {
        showOSD(armLookAtPhoto() ? lookAtPhotoOSD() : nothingToLookAtOSD());
        return;
    }

    if ((message as MessageBGtoCS).scriptId !== scriptId && message.type !== MessageTypeUItoCS.EXPORT_CSS) {
        return;
    }

    if ((message as MessageBGtoCS).scriptId === scriptId) {
        didConnect = true;
        stopConnectionRetry();
    }

    logInfoCollapsed(`onMessage[${message.type}]`, message);
    switch (message.type) {
        case MessageTypeBGtoCS.ADD_CSS_FILTER:
        case MessageTypeBGtoCS.ADD_STATIC_THEME: {
            const {css, detectDarkTheme, detectorHints, tameImages} = message.data;
            showTheme(() => {
                removeDynamicTheme();
                createOrUpdateStyle(css, message.type === MessageTypeBGtoCS.ADD_STATIC_THEME ? 'static' : 'filter');
                if (message.type === MessageTypeBGtoCS.ADD_CSS_FILTER) {
                    runExtensionUi(filterReachesTopLayer(message.data.theme?.engine, isFirefox));
                } else {
                    stopExtensionUi();
                }
                writeEnabledForHost(true);
                updateImageTriage(tameImages, message.type === MessageTypeBGtoCS.ADD_STATIC_THEME ? 'dynamic' : 'filter');
                updateSiteFixes(message.data.siteFixes);
            }, removeStyle, detectDarkTheme, detectorHints);
            break;
        }
        case MessageTypeBGtoCS.ADD_SVG_FILTER: {
            const {css, svgMatrix, svgReverseMatrix, detectDarkTheme, detectorHints, tameImages} = message.data;
            showTheme(() => {
                removeDynamicTheme();
                createOrUpdateSVGFilter(svgMatrix, svgReverseMatrix);
                createOrUpdateStyle(css, 'filter');
                runExtensionUi(false); // Chrome only (Firefox gets the SVG filter as ADD_CSS_FILTER): top layer not measured
                writeEnabledForHost(true);
                updateImageTriage(tameImages, 'filter');
                updateSiteFixes(message.data.siteFixes);
            }, () => {
                removeStyle();
                removeSVGFilter();
            }, detectDarkTheme, detectorHints);
            break;
        }
        case MessageTypeBGtoCS.ADD_DYNAMIC_THEME: {
            const {theme, fixes, isIFrame, detectDarkTheme, detectorHints, tameImages} = message.data;
            showTheme(() => {
                removeStyle();
                stopExtensionUi();
                createOrUpdateDynamicTheme(theme, fixes, isIFrame);
                writeEnabledForHost(true);
                updateImageTriage(tameImages, 'dynamic');
                updateSiteFixes(message.data.siteFixes);
            }, removeDynamicTheme, detectDarkTheme, detectorHints);
            if (__TEST__) {
                darkReaderDynamicThemeStateForTesting = 'ready';
                sendMessageForTesting('darkreader-dynamic-theme-ready');
                sendMessageForTesting(`darkreader-dynamic-theme-ready-${document.location.pathname}`);
            }
            break;
        }
        case MessageTypeUItoCS.EXPORT_CSS:
            collectCSS().then((collectedCSS) => sendMessage({type: MessageTypeCStoUI.EXPORT_CSS_RESPONSE, data: collectedCSS}));
            break;
        case MessageTypeBGtoCS.SHOW_OSD:
            showOSD(message.data);
            break;
        case MessageTypeBGtoCS.OFFENDER_REQUEST: {
            const {id, op, args} = message.data;
            let result: any = null;
            try {
                result = handleOffenderRequest(op, args);
            } catch (err) {
                logWarn(`AI Enhance request ${op} failed: ${String(err)}`);
            }
            sendMessage({type: MessageTypeCStoBG.OFFENDER_RESPONSE, data: {id, result}});
            break;
        }
        case MessageTypeBGtoCS.UNSUPPORTED_SENDER:
        case MessageTypeBGtoCS.CLEAN_UP:
            removeStyle();
            removeSVGFilter();
            removeDynamicTheme();
            stopImageTriage();
            stopHoverReveal();
            stopExtensionUi();
            // MyEyes!: a page left alone because it is already dark still gets its AI Enhance fixes
            updateSiteFixes(message.data?.siteFixes);
            stopDarkThemeDetector();
            stopHold();
            writeEnabledForHost(false);
            break;
        default:
            break;
    }
}

// Document Picture-in-Picture windows (e.g. opened by Google Meet) may match
// prefers-color-scheme: dark regardless of the system color scheme,
// so their color scheme should not affect automation
const isPictureInPicture = matchMedia('(display-mode: picture-in-picture)').matches;

function sendConnectionOrResumeMessage(type: MessageTypeCStoBG.DOCUMENT_CONNECT | MessageTypeCStoBG.DOCUMENT_RESUME) {
    sendMessage(
        {
            type,
            scriptId,
            data: (__CHROMIUM_MV2__ || __CHROMIUM_MV3__) ? {
                isDark: isSystemDarkModeEnabled(),
                isTopFrame: window === window.top,
                isPictureInPicture,
            } : {
                isDark: isSystemDarkModeEnabled(),
            },
        });
}

function scheduleConnectionRetry() {
    stopConnectionRetry();
    if (didConnect || unloaded || connectionRetries >= CONNECTION_RETRIES) {
        return;
    }
    connectionTimeoutId = setTimeout(() => {
        connectionTimeoutId = 0;
        if (didConnect || unloaded) {
            return;
        }
        connectionRetries++;
        sendConnectionOrResumeMessage(MessageTypeCStoBG.DOCUMENT_CONNECT);
        scheduleConnectionRetry();
    }, CONNECTION_TIMEOUT);
}

function stopConnectionRetry() {
    if (connectionTimeoutId) {
        clearTimeout(connectionTimeoutId);
        connectionTimeoutId = 0;
    }
}

if (!isPictureInPicture) {
    runColorSchemeChangeDetector((isDark) =>
        sendMessage({type: MessageTypeCStoBG.COLOR_SCHEME_CHANGE, data: {isDark}})
    );
}

chrome.runtime.onMessage.addListener(onMessage);
sendConnectionOrResumeMessage(MessageTypeCStoBG.DOCUMENT_CONNECT);
scheduleConnectionRetry();

// MyEyes!: debug builds mark every page they run on, so foxmcp.load_temp_addon can tell a loaded dev
// build from the installed signed release (which never sets it). `__DEBUG__` is false in release builds.
if (__DEBUG__) {
    document.documentElement?.setAttribute('data-myeyes-debug', '1');
}

function onPageHide(e: PageTransitionEvent) {
    if (e.persisted === false) {
        sendMessage({type: MessageTypeCStoBG.DOCUMENT_FORGET, scriptId});
    }
}

function onFreeze() {
    sendMessage({type: MessageTypeCStoBG.DOCUMENT_FREEZE});
}

function onResume() {
    sendConnectionOrResumeMessage(MessageTypeCStoBG.DOCUMENT_RESUME);
}

function onDarkThemeDetected() {
    writeEnabledForHost(false);
    sendMessage({type: MessageTypeCStoBG.DARK_THEME_DETECTED});
}

// MyEyes!: a page judged dark before `load` turned out light. The background decides what to do
// (it knows the current settings) and sends the theme back, with the detector switched off.
function onPageTurnedLight() {
    rememberDark(false);
    sendMessage({type: MessageTypeCStoBG.DARK_THEME_NOT_DETECTED});
}

// Thunderbird does not have "tabs", and emails aren't 'frozen' or 'cached'.
// And will currently error: `Promise rejected after context unloaded: Actor 'Conduits' destroyed before query 'RuntimeMessage' was resolved`
if (!__THUNDERBIRD__) {
    addEventListener('pagehide', onPageHide, {passive: true});
    addEventListener('freeze', onFreeze, {passive: true});
    addEventListener('resume', onResume, {passive: true});
}

if (__TEST__) {
    async function awaitDOMContentLoaded() {
        if (document.readyState === 'loading') {
            return new Promise<void>((resolve) => {
                addEventListener('DOMContentLoaded', () => resolve(), {passive: true});
            });
        }
    }

    async function awaitDarkReaderReady() {
        if (darkReaderDynamicThemeStateForTesting !== 'ready') {
            return new Promise<void>((resolve) => {
                document.addEventListener('test-message', (event) => {
                    const message = (event as CustomEvent).detail;
                    if (message === 'darkreader-dynamic-theme-ready' && darkReaderDynamicThemeStateForTesting === 'ready') {
                        resolve();
                    }
                }, {passive: true});
            });
        }
    }

    const socket = new WebSocket(`ws://localhost:8894`);
    socket.onopen = async () => {
        document.addEventListener('test-message', (e) => {
            socket.send(JSON.stringify({
                data: {
                    type: 'page',
                    uuid: (e as CustomEvent).detail,
                },
                id: null,
            }));
        }, {passive: true});

        // Wait for DOM to be complete
        // Note that here we wait only for DOM parsing and not for sub-resource load
        await awaitDOMContentLoaded();
        await awaitDarkReaderReady();
        socket.send(JSON.stringify({
            data: {
                type: 'page',
                message: 'page-ready',
                uuid: `ready-${document.location.pathname}`,
            },
            id: null,
        }));
    };

    if (__FIREFOX_MV2__) {
        socket.onmessage = (e) => {
            function respond(data: any) {
                socket.send(JSON.stringify({id, data}));
            }

            const {id, data, type} = JSON.parse(e.data);
            switch (type) {
                case 'firefox-getColorScheme': {
                    respond(isSystemDarkModeEnabled() ? 'dark' : 'light');
                    break;
                }
                case 'firefox-emulateColorScheme': {
                    emulateColorScheme(data);
                    respond(undefined);
                    break;
                }
            }
        };
    }
}
