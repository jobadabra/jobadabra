// The Apply batch's card in Application sessions, kept current (renderer/batch-card.js words it; pages/sessions.js draws it): the app's 'applyBatch' event at every step,
// its state again when the window opens or reloads mid-batch, and a redraw every 30 s while it prepares, so "still working · 2 min" moves. Owner, 16 Dec 2026.
import {shared} from './shared.js';
import {renderDock} from './sessions.js';
import {el} from '../components.js';
import {t} from '../../i18n/index.js';
import {applyingProgress, batchControls, begunToast, justBegun} from '../batch-card.js';
import {toastMessage} from './startup.js';

export const TICK_MS = 15_000;
let ticker = null;
/** A new state from the app (null: no batch): kept, drawn, and the redraw clock runs only while it prepares. `announce`: a batch just begun says so once (not a window that opens mid-batch). */
export function setBatch(state, {announce = true} = {}) {
  if (announce && justBegun(shared.applyBatch, state)) toastMessage({...begunToast(state), target: begunToast(state).target, tone: 'info'});   // only once the app has begun it (review of #4805)
  shared.applyBatch = state || null;
  paintProgress();
}
function redrawProgress() {
  renderDock();
  window.dispatchEvent(new Event('apply-batch-changed'));   // Recent activity's rows
}
function paintProgress() {
  clearInterval(ticker);
  ticker = applyingProgress(shared) ? setInterval(redrawProgress, TICK_MS) : null;
  redrawProgress();
  if (!document.querySelector('.view[data-view="sessions"]')?.hidden) document.dispatchEvent(new Event('applying-stage'));
}
// The sessions list rebuilds its cards independently of batch updates.
function showBatchControls() {
  const card = document.querySelector('#sd-cards .sd-batch');
  if (!card) return;
  const batch = shared.applyBatch;
  const {action, jobs} = batchControls(batch);
  if (action === 'restart') {
    const button = el('button', 'secondary', t('pagesApplyBatch.restart'));
    button.dataset.action = 'batch-restart';
    button.onclick = () => {
      if (shared.applyBatch === batch) window.dispatchEvent(new CustomEvent('apply-batch-restart', {detail: batch}));
    };
    card.querySelector('[data-action="batch-ai"]')?.replaceWith(button);
  }
  const summary = card.querySelector('.sd-more');
  if (!summary || !jobs.length) return;
  const details = el('details', 'plain small');
  details.append(el('summary', '', summary.textContent));
  const list = el('ul', 'batch-left');
  for (const job of jobs) {
    if (job.count && !job.title && !job.company && job.why === 'credits') {
      list.append(el('li', '', t('pagesApplyBatch.aiFailed', {count: job.count})));
      continue;
    }
    const reason = t(`pagesApplyBatch.${job.why === 'credits' ? 'credit' : job.why + 'Reason'}`);
    list.append(el('li', '', [job.title, job.company, reason].filter(Boolean).join(' · ')));
  }
  details.append(list);
  summary.replaceWith(details);
}

/** At start: hear the app, and ask once for a batch already under way. */
export function initBatchDock(pilot = window.pilot) {
  const dock = document.getElementById('sessions-dock');
  const reserve = () => document.querySelector('main').style.setProperty('--sessions-height', `${dock.offsetHeight}px`);
  new ResizeObserver(reserve).observe(dock);
  reserve();
  new MutationObserver(showBatchControls).observe(document.getElementById('sd-cards'), {childList: true});
  pilot.onApplyBatch?.(setBatch);
  window.addEventListener('apply-start-changed', paintProgress);
  window.addEventListener('apply-batch', event => setBatch(event.detail));
  window.addEventListener('apply-batch-ai', () => { void import('./settings.js').then(({openSetting}) => openSetting('ai')); });   // the card's AI settings (pages/sessions.js)   // the window's own states of the batch: ready for the check, then gone (pages/jobs-apply.js)
  Promise.resolve(pilot.applyBatchState?.()).then(state => { if (state) setBatch(state, {announce: false}); }).catch(() => {});
}
