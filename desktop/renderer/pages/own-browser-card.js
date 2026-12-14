// Settings → Apply → "Jobadabra's browser": whether it is there, its download with the share and Cancel, or its size and Re-download. Why (14 Dec 2026, owner: "I don't see in Settings → Apply how to download the browser").
// The same download as every pop-up's (pages/browser-progress.js, lib/background-browser-download.js): no second path. Guard: test/unit/renderer/own-browser-card.test.js.
import '../../i18n/screens-pages.js';
import {number} from '../../i18n/format.js';
import {t} from '../../i18n/index.js';
import {settingRefused} from '../setting-save.js';
import {browserNow, browserView, showBrowserProgress} from './browser-progress.js';
import {$, show} from './core.js';
import {drawBrowserRow} from './schedule-browser.js';

const word = (key, values) => t(`pagesCheckBrowser.${key}`, values);

/** What the card says for the browser's latest event: {label, detail, tone, action: 'start' | 'cancel' | 'again', button, share (a number draws the bar)}. Pure. */
export function cardView(event = {}) {
  const {step = 'none', size = 0, error = ''} = event || {};
  if (step === 'ready') return {label: word('cardReady'), detail: size ? word('cardSize', {size: number(Math.round(size / 1048576))}) : '', tone: 'is-on', action: 'again', button: word('cardAgain')};
  if (step === 'failed') return {label: t('pagesDownloads.browserFailed'), detail: error || word('once'), tone: 'is-warn', action: 'start', button: t('pagesCommon.tryAgainShort')};
  if (step === 'none' || step === 'cancelled') return {label: word('cardNone'), detail: word('once'), tone: '', action: 'start', button: t('pagesDownloads.download')};
  const {share} = browserView(event), percent = Math.floor((share || 0) * 100);
  const label = step === 'unpack' ? word('cardUnpack') : share === null ? word('cardGetting') : word('cardPercent', {percent});
  const sizes = step === 'download' ? browserView(event).right.split(' · ').at(-1) : '';
  return {label, detail: sizes || word('once'), tone: 'is-warn', action: 'cancel', button: t('pagesCommon.cancel'), share: share || 0};
}

async function press(action) {
  if (action === 'cancel') { await window.pilot.backgroundBrowserCancel(); return; }
  const state = await window.pilot.backgroundBrowserStart({again: action === 'again'});
  if (state.refused) settingRefused(word('cardBusyText'), {title: word('cardBusy'), target: {card: 'own-browser'}});
  else showBrowserProgress(state);
}

let sized = 0;   // the size of the browser that is there, as main last measured it: an event that only says 'ready' has none
async function measure() {
  const state = await window.pilot.backgroundBrowserState();
  if (state.step === 'ready' && state.size) { sized = state.size; paint(); }
}

function paint() {
  const event = browserNow(), node = $('own-browser-state'), bar = $('own-browser-bar');
  if (!node || !event) return;   // main has not answered yet: the card never guesses
  if (event.size) sized = event.size;
  if (event.step !== 'ready') sized = 0; else if (!sized) measure().catch(() => {});
  const view = cardView({...event, size: sized});
  drawBrowserRow(node, view, press);
  show(bar, view.share !== undefined);
  bar.firstElementChild.style.width = `${Math.round((view.share || 0) * 100)}%`;
}

/** Start-up (app.js): drawn now and at every step of the download. */
export function init() {
  document.addEventListener('browser-progress', paint);
  paint();
}
