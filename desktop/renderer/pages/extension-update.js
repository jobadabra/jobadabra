// The Chrome extension is older than the app: the notice in Settings → Connections → Chrome extension, the Jobs bar's item (renderer/jobs-notices.js), one pop-up and the ⌘K command, all drawn from one answer
// (lib/extension-update.js through renderer/extension-update-view.js), asked every minute, on focus and when the extension's card is read. It goes as soon as the version matches.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {inBrowser} from '../browser-words.js';
import {popUpDue, updateView} from '../extension-update-view.js';
import {setExtensionNotice} from '../jobs-notices.js';
import {$, show} from './core.js';

let view = null, browserApp = 'Google Chrome';
let toastMessage = () => {};   // startup.js's, handed in by app.js: importing it here makes a cycle through settings.js
const words = text => inBrowser(text, browserApp);   // Edge's name and address when the extension is there

// The pop-up, on any page (owner, 13 Dec 2026: "It should detect and it should popup saying to update"): its click opens the browser's extensions page. Remembered until the app closes (sessionStorage outlives ⌘R).
const SHOWN = 'extensionUpdatePopUp';
function popUp() {
  if (!popUpDue(view, sessionStorage.getItem(SHOWN))) return;
  sessionStorage.setItem(SHOWN, view.key);
  toastMessage({title: words(view.title), body: words(view.step), action: {label: view.button, run: openExtensionUpdate}, target: {card: 'extension'}, tone: 'warn'});
}

function paint() {
  show($('ext-update'), !!view);
  setExtensionNotice(view?.button ? {title: words(view.title), short: words(view.short), detail: words(view.step), button: view.button} : null);
  if (!view) return;
  $('ext-update').className = `alert settings-alert tone-${view.button ? 'warn' : 'info'}`;
  $('ext-update-title').textContent = words(view.title);
  $('ext-update-step').textContent = words(view.step);
  $('ext-update-still').textContent = words(view.still);
  show($('ext-update-still'), !!view.still);   // a beta's card says it in its step (next-stable): no empty line
  $('ext-update-open').textContent = view.button;
  show($('ext-update-open'), !!view.button);
  popUp();
}

/** Asks the app again and redraws every place; an answer that cannot be read leaves what is shown. browser: the app name of the browser the extension is in, when the caller knows it. */
export async function refreshExtensionUpdate(browser = '') {
  browserApp = browser || browserApp;
  try { view = updateView(await window.pilot.extensionUpdate()); } catch { return; }
  paint();
}

/** The one action: the browser's extensions page, its address on the clipboard too, and the step to take there. */
export async function openExtensionUpdate() {
  if (!view?.button) return;
  const result = await window.pilot.extensionPage().catch(() => null);
  toastMessage(words(t(result?.opened ? 'pagesExtensionUpdate.pageOpened' : 'pagesConnections.chromeFailed')), words(view.step), {card: 'extension'}, result?.opened ? 'info' : 'bad');
}

/** ⌘K: the same action, only while there is something to update. */
export const extensionUpdateCommands = () => (view?.button ? [{group: t('pagesExtraCommon.app'), label: words(t('pagesExtensionUpdate.palette')), hint: words(view.title), keywords: 'update upgrade chrome extension version old behind outdated', run: openExtensionUpdate}] : []);

/** Binds the notice's button and starts asking: now, every minute and when the window gets focus. Called once at start (app.js) with the window's pop-up; a failed ask keeps what is shown. */
export function init({toast}) {
  toastMessage = toast;
  $('ext-update-open').addEventListener('click', openExtensionUpdate);
  const ask = () => refreshExtensionUpdate();
  ask();
  setInterval(ask, 60 * 1000);
  window.addEventListener('focus', ask);
}
