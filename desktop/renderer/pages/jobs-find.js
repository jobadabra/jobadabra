// Jobs page, the "Find jobs" card on top (owner, 16 Oct 2026; centered magic card 24 Oct 2026): a big card on an empty first run; a search, its outcome, a failure
// or a refused press are one compact row (owner, 9 Dec 2026 sketch: "From a 290 px card to a 52 px row"; pages/find-row.js, renderer/find-row-model.js).
// Data: renderer/find-card-model.js. Guarded by: test/unit/renderer/find-card.test.js, find-row.test.js.
// It is in the page's first paint (owner, 26 Oct 2026: it came 2-3 s late and pushed the list down): as last drawn (renderer/late-blocks.js), else
// index.html's skeleton in its place; activity.js draws the real state with its first runs answer, not 2 s later. Guarded by: test/unit/renderer/late-blocks.test.js.
import {number as displayNumber} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill, tile} from '../components.js';
import {icon} from '../icons.js';
import {wand, wire} from '../magic.js';
import {jobCounts} from '../jobs-view.js';
import {findCard, findCardShown, keptFindCard, waitsForList} from '../find-card-model.js';
import {keepBlock, keptBlock} from '../late-blocks.js';
import {jobsState} from './jobs-state.js';
import {$, show} from './core.js';
import {showFullReport} from './full-report.js';
import {checkQueue} from './score-queue.js';
import {openSetting} from './settings.js';
import {openTopupDialog} from './topup-dialog.js';
import {refusalAction} from '../refusal.js';
import {findRow} from '../find-row-model.js';
import {drawRow} from './find-row.js';
import {freshSince, lastRunNew} from '../jobs-view.js';
import {shared} from './shared.js';

let signature = '', wasSearching = false, finishedHere = false, lastRuns = null;
let start = () => {};
let refused = null;   // the last press's refusal (renderer/refusal.js), shown on the card until the next press or search
export const wireFindCard = startSearch => { start = startSearch; };
// A finished search's row closed with × (coordinator 27 for the owner, 9 Dec 2026: "add an x (close) button"): that run's start is kept, so it stays closed after
// a reload, until the next search. Every finished row has it: done, done with problems or the time limit, failed, refused.
const DISMISSED = 'jobadabra.findRowDismissed';
const dismissedRun = () => { try { return globalThis.localStorage?.getItem(DISMISSED) || ''; } catch { return ''; } };
const dismissRun = key => { try { globalThis.localStorage?.setItem(DISMISSED, key); } catch { /* private storage off: closed for this window only */ } };
let rowContext = {};
let pages = {showJobsIn: () => {}, showRunsTab: () => {}, stopRunning: () => {}};   // app.js wireFindRow: the pages the row's buttons open, handed in (no import cycle)
/** The row's page actions, from app.js: {showJobsIn, showRunsTab, stopRunning}. */
export const wireFindRow = given => { pages = {...pages, ...given}; };   // what renderFindCard knows beyond the model: the running log, the finished run, its strong matches
// The press's refusal (renderer/refusal.js), or null to clear it (a new press). -> whether the card is on screen to say it (else the caller says it in a pop-up).
export function showFindRefused(why) {
  refused = why || null;
  renderFindCard();
  return !!$('find-card') && $('find-card').offsetParent !== null;
}

const button = (text, handler, className = 'primary') => Object.assign(el('button', className, text), {type: 'button', onclick: handler});

// This search's one number (find-card-model.js addedSoFar): the jobs it added to your list, a green "+9 added" beside the title (owner, 24 Oct 2026: scoring and its
// queue are internal, never shown). A search that added nothing yet shows no pill while it runs, and a quiet "No jobs added" when it is done.
// A search that ended at the 3-minute limit (model.partial, #3108) is an amber "Partial" when it added nothing: never the quiet "No jobs added" of a search that finished and found nothing.
const addedPill = (model, done) => (model.added ? pill(t('pagesShortJobs.m177', {"displayNumber": displayNumber(model.added)}), 'good') : done && model.partial ? pill(t('pagesJobs.partial'), 'warn') : done ? pill(t('pagesJobs.noAdded'), 'neutral') : null);
function findHead(title, model, lead, {done = false, spinner = false} = {}) {
  const row = el('div', 'find-head'), pillNode = addedPill(model, done);
  if (spinner) row.append(Object.assign(el('span', 'spinner'), {ariaHidden: 'true'}));
  row.append(el('h3', 'find-title', title), ...(pillNode ? [pillNode] : []), el('span', 'muted find-scope', t('pagesJobs.thisSearch')));
  const box = el('div', 'find-head-box');
  box.append(row, el('p', 'muted find-lead', lead));
  return box;
}

// The compact cards' one button, on the right (a done search and "Find more jobs"): a wand button, so it gets the cursor and the burst (magic.js).
const again = label => wand(button(label, () => start(), 'primary find-again'));

// The empty first run: the shared magic card (renderer/magic.css, like the Welcome card), the whole card is the Find jobs button (owner, 24 Oct 2026).
function drawEmpty(card) {
  card.className = 'card find-card is-empty magic';
  const twinkles = [0, 1, 2].map(() => Object.assign(el('span', 'magic-twinkle'), {ariaHidden: 'true'}));
  twinkles.forEach(node => node.append(icon('sparkle')));
  card.replaceChildren(...twinkles, tile('search'), el('span', 'eyebrow', t('pagesJobs.getStarted')), el('h2', 'magic-title', t('pagesCommon.findJobs')),
    el('p', 'muted subtitle magic-sub', t('pagesJobsHelp.searchHelp')),
    button(t('pagesCommon.findJobs'), () => start(), 'primary magic-go'));
  wire(card);
}

function draw(model) {
  const card = $('find-card');
  card.className = `card find-card is-${model.state}`;
  const row = findRow(model, rowContext);
  if (row) {
    drawRow(card, row, rowActions(model), {stoppable: !!rowContext.stoppable});
  } else if (model.state === 'empty') {
    drawEmpty(card);
  } else if (model.state === 'none') {   // a full list and no search finished here: the same compact card, one button (owner, 25 Oct 2026: "Find more jobs")
    const head = findHead(t('pagesControlStatus.findMore'), model, t('pagesAuditSecond.a100'));
    card.replaceChildren(head, again(t('pagesCommon.findJobs')));
  }
  card.removeAttribute('aria-busy');
  show(card, visible(model.state));
  document.body.dataset.findCard = model.state;
}

// The row's buttons for this model: Stop, Details (the full report, else the run in Reports → Run history), Show N new, Try again (or a refusal's way out), ×.
function rowActions(model) {
  const run = rowContext.run;
  const label = model.state === 'refused' ? refusalAction(model) : '';
  return {
    stop: button => pages.stopRunning(button),
    details: () => (model.runId ? showFullReport(model.runId) : pages.showRunsTab(run?.pageId)),
    show: () => pages.showJobsIn(t('pagesFindRow.newFromSearch'), freshSince(shared.allJobs, run?.startedAt).map(job => job.url)),
    retry: label ? () => (refused?.credit ? openTopupDialog(refused, {action: t('pagesCommon.findJobs'), retry: () => start()}) : openSetting('plan')) : () => start(),
    retryLabel: label || '',
    dismiss: () => { if (model.state === 'refused') refused = null; else dismissRun(run?.startedAt || 'refused'); signature = ''; renderFindCard(); },
  };
}

// The first paint (pages/jobs.js init): the card as it was last drawn; with nothing kept, index.html's skeleton stays until the runs answer.
export function paintFindCardFirst() {
  const kept = keptBlock('find-card');
  if (kept?.state && $('find-card')) draw(kept);
}

// Called with the window's first runs answer and every 2 s after (pages/activity.js), and when the job list is read (pages/jobs.js: its count).
export function renderFindCard(runsNow = lastRuns) {
  if (!$('find-card') || !runsNow) return;
  lastRuns = runsNow;
  const searching = !!runsNow.running && (runsNow.running.kind || 'search') === 'search';
  if (wasSearching && !searching) finishedHere = true;
  if (searching) finishedHere = false;
  wasSearching = searching;
  const counts = jobCounts(jobsState.lastJobsData);   // the same numbers as the counters below (jobs-view.js)
  const model = findCard({running: runsNow.running, last: (runsNow.runs || []).find(run => (run.kind || 'search') === 'search') || null,
    lastSearchAt: runsNow.lastSearchAt, listed: runsNow.listed ?? counts.total, anyJob: !!(runsNow.listed ?? counts.anyJob), finishedHere});   // runsNow.listed: only the screenshots set it
  if (waitsForList(model, runsNow.listed != null || !!jobsState.lastJobsData || !!jobsState.jobsRead)) return;   // the kept paint or the skeleton stays
  if (searching) refused = null;
  const last = (runsNow.runs || []).find(run => (run.kind || 'search') === 'search') || null;
  const closed = (model.state === 'done' || model.state === 'failed') && last?.startedAt && dismissedRun() === last.startedAt;
  const shown = refused ? {state: 'refused', problem: refused.text, credit: refused.credit, allowance: refused.allowance} : closed ? {state: 'none'} : model;
  const fresh = model.state === 'done' ? lastRunNew(runsNow, shared.allJobs) : null, checking = checkQueue();
  rowContext = {log: runsNow.running?.log || [], run: last, strong: fresh?.strong ?? null, checking: model.state === 'done' && checking ? checking.waiting : 0,
    stoppable: !!(runsNow.running?.live !== false && runsNow.running?.stoppable)};
  const key = JSON.stringify([shown, findRow(shown, rowContext)]);
  if (key === signature) return;
  signature = key;
  draw(shown);
  if (!refused) keepBlock('find-card', keptFindCard(model));   // a refusal is this launch's news, never the next start's first paint
}

// "Search done" belongs to the lists that hold job matches (jobs-filters.js findsMore): under Inbound or Applied a search would add rows to
// none of them, so it steps aside; the idle card never shows (find-card-model.js findCardShown). A search in progress, a refusal or a failure stay.
let listFinds = true;
const visible = state => findCardShown(state, listFinds);
/** Called by every Jobs redraw with whether the ticked filters hold job matches; shows or hides the card already drawn. Takes a boolean; returns nothing. */
export function followFilter(finds) {
  if (finds === listFinds) return;
  listFinds = finds;
  const card = $('find-card'), state = document.body.dataset.findCard;
  if (card && state) show(card, visible(state));
}

// The Find jobs card is showing its searching state: the rows without a score say Scoring… instead of Not scored.
export const searchingNow = () => document.body.dataset.findCard === 'searching';
