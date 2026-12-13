// A schedule row (Ready to send, Apply for me) while Jobadabra's browser is missing: it says so instead of "On", and its button downloads it right there, with the progress and Cancel.
// Why (13 Dec 2026, seen in the owner's app): without the browser every scheduled run was skipped, the row said "On · Tomorrow 09:00" and nobody was told. The run that was due starts after the download (lib/scheduled-apply.js).
// Also the plain rules of the pop-up and the Focus row for the same gap (pages/schedule-needs-browser.js draws them). Guard: test/unit/renderer/schedule-browser.test.js, schedule-needs-browser.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {applyOf} from '../apply-settings-model.js';
import {DEFAULT_SCHEDULE} from '../schedule-line.js';
import {browserView} from './browser-progress.js';

/** What the row says for the browser's latest event: null when the row can run (or main has not answered yet), else {label, detail, action: 'start' | 'cancel', button}. Pure. */
export function browserRow(event) {
  if (!event || event.step === 'ready') return null;
  if (event.step === 'none') return {label: t('pagesCheckBrowser.needs'), detail: t('pagesCheckBrowser.once'), action: 'start', button: t('pagesDownloads.download')};
  if (event.step === 'failed' || event.step === 'cancelled') return {label: t('pagesCheckBrowser.notDownloaded'), detail: t('pagesCheckBrowser.once'), action: 'start', button: t('pagesCommon.tryAgainShort')};
  return {label: t('pagesCheckBrowser.getting'), detail: browserView(event).right || t('pagesCheckBrowser.once'), action: 'cancel', button: t('pagesCommon.cancel')};
}

const pressBrowser = action => (action === 'cancel' ? window.pilot.backgroundBrowserCancel() : window.pilot.backgroundBrowserStart());
/** Draws that state into a row's state cell (`tone`: is-warn, is-on or ''). The same action keeps its button, so a press lands while the progress moves. `press(action)`: what the button does. */
export function drawBrowserRow(node, {label, detail, action, button, tone = 'is-warn'}, press = pressBrowser) {
  node.className = `task-state ${tone} has-action`;
  const held = node.querySelector('button');
  if (held?.dataset.action === action) { node.firstChild.textContent = label; node.querySelector('small').textContent = detail; held.textContent = button; return; }
  const go = Object.assign(document.createElement('button'), {type: 'button', className: 'secondary small', textContent: button});
  go.dataset.action = action;
  go.addEventListener('click', event => { event.preventDefault(); press(action); });
  node.replaceChildren(label, Object.assign(document.createElement('small'), {textContent: detail}), go);
}

/** The schedules that run on this computer and are on: 'ready', 'apply'. One whose next run our servers hold is left out. Pure. */
export function runsHere(settings) {
  if (!settings?.setupDone) return [];
  const on = kind => Number(settings.schedule?.[kind] ?? DEFAULT_SCHEDULE[kind]) > 0 && !settings.cloudRuns?.entries?.some(entry => entry.kind === kind && entry.state !== 'filled');
  return [...(settings.readyToldAt && on('ready') ? ['ready'] : []), ...(applyOf(settings).autoConfirmedAt && on('apply') ? ['apply'] : [])];
}

/** A moment's day on this computer's clock as 2026-12-13, so two days compare as text. Pure. */
export const dayOf = (at = new Date()) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

/** Whether the pop-up may open now. `event`: the browser's latest state (null = not known yet); `asked`: the day it was last shown. A download that runs needs no question; one that failed or was cancelled does. Pure. */
export const askDue = (settings, event, asked, day = dayOf()) => ['none', 'failed', 'cancelled'].includes(event?.step) && String(asked || '') < day && runsHere(settings).length > 0;

/** What Focus' row says: null when nothing is blocked, else {headline, detail, action, button}. Pure. */
export function moveOf(settings, event) {
  const kinds = runsHere(settings), row = kinds.length ? browserRow(event) : null;
  if (!row) return null;
  const going = row.action === 'cancel';
  return {headline: going ? row.label : t(`pagesScheduleApply.${kinds[0] === 'ready' ? 'browserTitle' : 'browserApplyTitle'}`), detail: going ? row.detail : `${row.label} · ${row.detail}`, action: row.action, button: row.button};
}
