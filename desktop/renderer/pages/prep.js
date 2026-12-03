// Interview prep kit (Focus → Prepare, Interviews → Prep): built from the job's description, your Profile and your past interviews,
// on the job's Notion page (src/ai/prep.py). When the role is unknown it asks for the description first. The dialog shows the kit
// itself, drawn by the job drawer's own component (interviewPrepView); kits are also built ahead (lib/auto-prep.js).
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import '../../i18n/focus-cards.js';
import {copyField} from '../../i18n/display-copy.js';
import {$, message, show} from './core.js';
import {loadFocus, markPrep} from './focus.js';
import {toastMessage} from './startup.js';
import {byStore} from '../store-words.js';
import {openView} from './nav.js';
import {openJobPanel} from './job-panel.js';
import {hintAfter} from '../own-key-hint.js';
import {shared} from './shared.js';
import {PREP_EVENT} from './interview-tabs.js';
import {pageParts} from '../job-page-view.js';
import {interviewPrepView} from '../job-drawer/parts.js';

let current = null;   // the Focus item the dialog is for
let step = '';        // the engine's current step (onPrepStep)
// One build at a time per job: closing the dialog doesn't stop it, and reopening joins it (one timer, one AI call),
// instead of starting a second build whose timer would fight the first one on the same line.
let running = null;   // {pageId, started, promise}
let timer = null;

function reset(item) {
  current = item;
  $('prep-title').textContent = t('pagesDynamicProfileReady.m296', {"value1": item.company || item.via || t('pagesExtraLabels.theInterview')});
  $('prep-context').textContent = [item.job, copyField(item, 'badge')].filter(Boolean).join(' · ');
  $('prep-text').value = '';
  $('prep-url').value = '';
  $('prep-kit').replaceChildren();
  show($('prep-kit'), false);
  show($('prep-describe'), false);
  show($('prep-open'), false);
  message('prep-message', '');
  $('prep-go').disabled = false;
  $('prep-go').textContent = t('pagesCommon.prepareInterview');
}

function tick() {
  if (!running || running.pageId !== current?.page_id) return;
  message('prep-message', `${step}… ${Math.round((Date.now() - running.started) / 1000)} s`, 'waiting');
}

// The kit where it is: its Notion page, else the job's page here, Prep tab (the button's words follow: the Notion label is index.html's).
function showOpen() {
  $('prep-open').textContent = current.notion_url ? $('prep-open').dataset.notionLabel : t('pagesProfileMore.openPrep');
  show($('prep-open'), !!(current.notion_url || current.url || current.job_url));
}

// Draws the job's kit in the dialog (the job drawer's Application → Preparation component): 'shown', 'none' (read, no kit yet),
// 'failed' (the read failed: never taken for "no kit", which would start a paid build over a kit already built ahead) or 'moved'.
async function showKit() {
  const item = current;
  const rest = await window.pilot.jobPageRest(item.url || item.job_url || '', item.page_id).catch(error => ({error: error.message}));
  if (current !== item) return 'moved';   // the dialog moved on to another job
  if (!rest || rest.error) return 'failed';
  const nodes = interviewPrepView(pageParts(rest));
  $('prep-kit').replaceChildren(...nodes);
  show($('prep-kit'), nodes.length > 0);
  return nodes.length > 0 ? 'shown' : 'none';
}

async function build() {
  if (!running || running.pageId !== current.page_id) {
    step = t('pagesJobs.starting');
    const pageId = current.page_id;
    running = {pageId, started: Date.now(),
      promise: window.pilot.interviewPrep(pageId).catch(error => ({ok: false, text: error.message}))};
    markPrep(pageId, 'building');
    running.promise.then(result => markPrep(pageId, result.ok ? 'ready' : 'idle'));  // the row, even with the dialog closed
  }
  const mine = running;
  clearInterval(timer);
  timer = setInterval(tick, 1000);
  tick();
  $('prep-go').disabled = true;
  const result = await mine.promise;
  if (running === mine) { running = null; clearInterval(timer); }
  if (current?.page_id !== mine.pageId) return;  // the dialog shows another job now
  $('prep-go').disabled = false;
  if (result.needs_description) {
    show($('prep-describe'), true);
    $('prep-go').textContent = t('pagesProfileMore.savePrepare');
    message('prep-message', copyField(result, 'text'), 'info');
    $('prep-text').focus();
    return;
  }
  message('prep-message', copyField(result, 'text') || '', result.ok ? 'ok' : 'error');
  if (result.ok) {
    hintAfter($('prep-message'), shared.state, () => import('./settings.js').then(({openSetting}) => { openSetting('ai'); }));   // Free AI wrote it: stronger prep with an own key
    showOpen();
    $('prep-go').textContent = t('pagesProfileMore.prepareAgain');
    showKit();
    toastMessage(t('pagesProfileMore.prepReady'), t('pagesDynamicProfileReady.m297', {"value1": current.company || current.via || '', "job": current.job, "byStore": byStore(t('pagesProfileMore.notionPage'), t('pagesDynamicProfileReady.page'))}), {view: 'jobs', job: current.url || current.job_url || ''}, 'good');
    loadFocus();
  }
}

// The build running for a job, or null: Recent activity's interview card shows "Building…" until it settles.
export const prepRunning = pageId => (running?.pageId === pageId ? running.promise : null);
// Interviews → Prep (Next up, the Calendar's agenda): the kit when there is one (built ahead), else it is built now.
export async function viewPrep(item) {
  reset(item);
  $('prep-dialog').showModal();
  if (running?.pageId === item.page_id) { build(); return; }   // being built: join it
  message('prep-message', t('pagesCommon.reading'), 'waiting');
  const kit = await showKit();
  if (kit === 'moved') return;
  if (kit === 'failed') { message('prep-message', t('pagesCommon.prepReadFailed'), 'error'); return; }   // Prepare stays the user's click
  if (kit === 'none') { markPrep(item.page_id, 'building'); build(); return; }
  message('prep-message', '');
  showOpen();
  $('prep-go').textContent = t('pagesProfileMore.prepareAgain');
}
export function openPrep(item) {
  markPrep(item.page_id, 'building');  // the row changes before the dialog opens
  reset(item);
  $('prep-dialog').showModal();
  build();
}

export async function init() {
  window.pilot.onPrepStep(text => { step = text; });
  // Interviews → Prep (calendar.js, interview-glance.js openPrepEvent): an event, not an import, so the Interviews pages don't import this dialog's graph.
  window.addEventListener(PREP_EVENT, event => viewPrep(event.detail));
  window.pilot.onPrepBuilt(({pageId, ok}) => {   // built ahead (lib/auto-prep.js): the Prepare card, and the dialog if it shows that job
    markPrep(pageId, ok ? 'ready' : 'idle');
    if (ok && current?.page_id === pageId && $('prep-dialog').open && !running) showKit();
  });

  $('prep-open').dataset.notionLabel = $('prep-open').textContent;
  $('prep-open').addEventListener('click', () => {
    if (!current) return;
    if (current.notion_url) { window.pilot.openExternal(current.notion_url); return; }
    const url = current.url || current.job_url;
    if (!url) return;
    $('prep-dialog').close();
    openView('jobs');
    openJobPanel({url, title: current.job, company: current.company || current.via}, 'prep');
  });
  $('prep-go').addEventListener('click', async event => {
    event.preventDefault();
    if (!current) return;
    if (!$('prep-describe').hidden) {
      const text = $('prep-text').value.trim(), url = $('prep-url').value.trim();
      if (!text && !url) { message('prep-message', t('pagesProfileMore.pasteDescription'), 'error'); return; }
      $('prep-go').disabled = true;
      message('prep-message', t('pagesProfileMore.savingDescription'), 'waiting');
      const saved = await window.pilot.describeJob(current.page_id, text, url).catch(error => ({ok: false, text: error.message}));
      $('prep-go').disabled = false;
      if (!saved.ok) { message('prep-message', saved.text, 'error'); return; }
      show($('prep-describe'), false);
    }
    build();
  });
}
