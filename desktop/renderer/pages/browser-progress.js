// Jobadabra's browser for Background automation (spec 2026-10-27-background-apply-execution, step B): offered on every spot marked
// data-browser-progress="offer" (the Applying page while the saved mode needs it, the Apply dialog after "Download Jobadabra's browser first"),
// downloaded only on the person's press, its progress with Cancel. Drawn with the LibreOffice download's block (office-progress.js drawProgress);
// fed by main's 'backgroundBrowserProgress' event (lib/background-browser-download.js). Guard: test/unit/renderer/browser-progress.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {number} from '../../i18n/format.js';
import {Eta} from '../eta.js';
import {computerOf, drawProgress} from './office-progress.js';

const MB = bytes => Math.round(bytes / 1048576);
const etas = new Map();
const etaOf = started => { if (!etas.has(started)) etas.set(started, new Eta(0)); return etas.get(started); };
const AT = {checking: 0, download: 0, unpack: 2};
// Why (1 Nov 2026, #2485): Localized display keys preserve this rule: Background and Full automation both run in this browser, so the offer names neither mode and promises nothing about who presses Submit.
const OFFER = {title: t('pagesDownloads.browserOffer'), right: '', share: null, steps: [],
  fine: t('pagesDownloads.browserSize'), action: t('pagesDownloads.download')};

/** One event -> what a spot shows: {hidden} or {title, right, share, steps: [{text, kind: done|now|next}], fine, action}. offer: this spot may offer the download. */
export function browserView(event = {}, {offer = false, platform = 'darwin', now = Date.now()} = {}) {
  const {step = 'none', bytes = 0, total = 0, started = now, error = ''} = event;
  if (step === 'ready') return {hidden: true};
  if (step === 'none') return offer ? OFFER : {hidden: true};
  if (step === 'failed' || step === 'cancelled') {
    return {title: step === 'failed' ? t('pagesDownloads.browserFailed') : t('pagesDownloads.browserCancelled'), right: '', share: null, steps: [],
      fine: `${step === 'failed' ? `${error} ` : ''}${t('pagesDownloads.standardWorks')}`, action: t('pagesCommon.tryAgainShort')};
  }
  const at = AT[step] ?? 0, seconds = (now - started) / 1000, speed = seconds > 2 ? bytes / seconds : 0;
  const leftText = step === 'download' && total && speed ? etaOf(started).text(seconds, bytes, total).replace(/^ · /, ', ') : '';
  const sizes = total ? t('pagesDownloads.sizes', {done: number(MB(bytes)), total: number(MB(total))}) : t('pagesDownloads.size', {done: number(MB(bytes))});
  const share = step === 'download' ? (total ? bytes / total : null) : step === 'unpack' ? 1 : null;
  const texts = [step === 'checking' ? t('pagesDownloads.rightVersion') : t('pagesDownloads.downloading', {sizes, left: leftText}),
    t('pagesDownloads.genuine'), t('pagesDownloads.unpacking', {computer: computerOf(platform)})];
  return {title: t('pagesDownloads.browserGetting'), right: step === 'download' ? `${share === null ? '' : `${Math.floor(share * 100)}% · `}${sizes}` : '', share,
    steps: texts.map((text, i) => ({text, kind: i < at ? 'done' : i === at ? 'now' : 'next'})), fine: t('pagesDownloads.browserOnce'), action: t('pagesCommon.cancel')};
}

/** The same event in few words, for a spot inside a dialog that goes on by itself after the download (the form check): a title, the share, the bar, one line; no list of steps, and no button: the dialog's footer holds Cancel or Try again (owner, 13 Dec 2026). Pure. */
export function shortView(event = {}, options = {}) {
  const view = browserView(event.step === 'none' ? {step: 'checking'} : event, options);   // asked for and not answered yet: never an empty dialog
  if (view.hidden) return view;
  const stopped = event.step === 'failed' || event.step === 'cancelled';
  return {...view, title: stopped ? view.title : t('pagesCheckBrowser.getting'), steps: [], bar: !stopped, footer: true, fine: stopped ? `${event.step === 'failed' && event.error ? `${event.error} ` : ''}${t(`pagesCheckBrowser.${options.forApply ? 'applyRetryFine' : 'retryFine'}`)}` : t(`pagesCheckBrowser.${options.resumed ? 'resumed' : options.forApply ? 'applyFine' : 'gettingFine'}`)};
}

let last = {step: 'none'}, known = false;   // known: main told this window about the browser at least once
/** The latest the window knows of the browser ({step, …}), or null before main answered: a row then never claims that it is missing. */
export const browserNow = () => (known ? last : null);
let waiting = [];   // what a press waits for: each is told 'true' when the browser is there, 'false' when the download was cancelled
const settle = answer => { const now = waiting; waiting = []; for (const done of now) done(answer); };
/**
 * Has the browser there for what the person just pressed: resolves true at once when it is, else downloads it in `box` with its progress; the caller's footer cancels or starts it again (browserPress). `waits()` is called when a download is needed.
 * Resolves false after Cancel, and after a failed download the person leaves (leaveBrowser); "Try again" goes on waiting.
 */
export async function needBrowser(box, {waits = () => {}, pilot = window.pilot} = {}) {
  if ((await pilot.backgroundBrowserState()).step === 'ready') return true;
  waits();
  box.dataset.browserProgress = 'short';
  const there = new Promise(resolve => waiting.push(resolve));
  showBrowserProgress(await pilot.backgroundBrowserStart());
  try { return await there; } finally { delete box.dataset.browserProgress; box.hidden = true; }
}
/** The footer button of a dialog whose spot is 'short': what it does now, 'start' (Try again, after a failure) or 'cancel'. `press` does it. */
export const browserPress = {now: () => (last.step === 'failed' ? 'start' : 'cancel'), press: () => (browserPress.now() === 'start' ? window.pilot.backgroundBrowserStart().then(showBrowserProgress) : window.pilot.backgroundBrowserCancel())};
/** The dialog that shows a failed download was closed: nothing waits for it any more, and the next start does not try it again by itself (the Cancel call also forgets it). */
export const leaveBrowser = () => { if (last.step === 'failed') { window.pilot.backgroundBrowserCancel(); settle(false); } };
/** Draw the latest event on every marked spot; a spot offers the download only when it says data-browser-progress="offer". */
export function showBrowserProgress(event = last) {
  if (event !== last) known = true;
  last = event;
  for (const box of document.querySelectorAll('[data-browser-progress]')) {
    box.classList.add('progress', 'office-progress'); box.setAttribute('role', 'status');
    drawProgress(box, (box.dataset.browserProgress === 'short' ? shortView : browserView)(event, {offer: box.dataset.browserProgress === 'offer', platform: window.pilot.platform, forApply: box.id === 'apply-needs-browser', resumed: !!box.dataset.resumed}),
      {start: () => window.pilot.backgroundBrowserStart().then(showBrowserProgress), cancel: () => window.pilot.backgroundBrowserCancel()});
  }
  document.dispatchEvent(new Event('browser-progress'));   // Settings' schedule rows (pages/schedule-browser.js)
  if (event.step === 'ready' || event.step === 'cancelled') settle(event.step === 'ready');
}
/** Offer (or stop offering) the download on one spot, then draw it. */
export function offerBrowser(box, offer) {
  if (!box) return;
  box.dataset.browserProgress = offer ? 'offer' : 'quiet';
  showBrowserProgress();
}
/** Listen for main's download events and draw the current state once at start-up; a failed state read leaves the spots quiet (the caller catches). */
export async function startBrowserProgress() {
  window.pilot.onBackgroundBrowserProgress(showBrowserProgress);
  showBrowserProgress(await window.pilot.backgroundBrowserState());
}
