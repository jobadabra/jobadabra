// The Apply batch's card in Application sessions, kept current (renderer/batch-card.js words it; pages/sessions.js draws it): the app's 'applyBatch' event at every step,
// its state again when the window opens or reloads mid-batch, and a redraw every 30 s while it prepares, so "still working · 2 min" moves. Owner, 16 Dec 2026.
import {shared} from './shared.js';
import {renderDock} from './sessions.js';
import {begunToast, justBegun} from '../batch-card.js';
import {toastMessage} from './startup.js';

export const TICK_MS = 30_000;
let ticker = null;
/** A new state from the app (null: no batch): kept, drawn, and the redraw clock runs only while it prepares. `announce`: a batch just begun says so once (not a window that opens mid-batch). */
export function setBatch(state, {announce = true} = {}) {
  if (announce && justBegun(shared.applyBatch, state)) toastMessage({...begunToast(state), target: {view: 'sessions'}, tone: 'info'});   // only once the app has begun it (review of #4805)
  shared.applyBatch = state || null;
  clearInterval(ticker);
  ticker = shared.applyBatch?.state === 'preparing' ? setInterval(renderDock, TICK_MS) : null;
  renderDock();
}
/** At start: hear the app, and ask once for a batch already under way. */
export function initBatchDock(pilot = window.pilot) {
  pilot.onApplyBatch?.(setBatch);
  window.addEventListener('apply-batch', event => setBatch(event.detail));
  window.addEventListener('apply-batch-ai', () => { void import('./settings.js').then(({openSetting}) => openSetting('ai')); });   // the card's AI settings (pages/sessions.js)   // the window's own states of the batch: ready for the check, then gone (pages/jobs-apply.js)
  Promise.resolve(pilot.applyBatchState?.()).then(state => { if (state) setBatch(state, {announce: false}); }).catch(() => {});
}
