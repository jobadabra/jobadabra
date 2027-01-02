// Applying's sections and drawer (owner, 17 Dec 2026, mockup "Applying screen states" 1-7): the count line, Did you submit these?, Just sent, and the session drawer.
// Applying now's rows (#ss-list) stay session-log.js's; this file draws what is around them. Its buttons are the app's own (deps from app.js): nothing here submits.
import '../../i18n/screens-pages.js';
import {applyingProgress} from '../batch-card.js';
import {t} from '../../i18n/index.js';
import {date as displayDate} from '../../i18n/format.js';
import {el, pill} from '../components.js';
import {emptyState, reviewList} from '../page-parts.js';
import {pressedMoved, pressedUnsure, runOf} from '../ready-groups.js';
import {companyOf} from '../job-row-model.js';
import {isSent} from '../jobs-view.js';
import {jobKeyOf} from '../same-job.js';
import {stageTone} from '../jobs-board-rules.js';
import {stageName} from './page-labels.js';
import {placeToasts} from '../toast-place.js';
import {sentEmpty} from '../jobs-freshness.js';
import {onLeaveView} from './view-leave.js';
import {shared} from './shared.js';
import {$, show} from './core.js';

const word = (key, values) => t(`pagesApplying.${key}`, values);
export const WEEK_MS = 7 * 24 * 3600 * 1000;
let deps = {open: () => {}, applied: () => {}, sentJob: () => {}};

/** Submit was pressed and no confirmation came back (ready-groups.js pressedUnsure): the person says whether it went. -> those sessions of the Applying list (none for a missing list). */
export const unsureOf = list => (list || []).filter(item => pressedUnsure(runOf(item)) && !pressedMoved(item.background) && item.outcome !== 'submitted');
/** Submit was pressed, the page went on with no error and no form, and no confirmation was read: drawn in Sent as "Not confirmed yet" (A63/A65). */
export const movedOf = list => (list || []).filter(item => pressedMoved(item.background) && !item.outcome);
/** The Applying list's other sessions, drawn under Applying now (none for a missing list). */
export const nowOf = list => (list || []).filter(item => !pressedUnsure(runOf(item)));
/**
 * The rows of one stage drawn as session rows ('filling' or 'needs'); a Submit pressed unconfirmed is under Did you submit these? instead. `stageOf` comes from
 * session-log.js, which knows each Chrome tab (session-needs.js), so this page does not import it (no import cycle).
 */
export const rowsOf = (list, stage, stageOf) => nowOf(list).filter(item => stageOf(item) === stage);
const pword = (key, values) => t(`pagesPipeline.${key}`, values);
/** Jobs sent in the last 7 days (the Applied card's own rule, jobs-view.js isSent), newest first. */
export const justSent = (jobs, now = Date.now()) => (jobs || []).map(job => ({job, at: Date.parse(String(job.applied_on || '').slice(0, 10))}))
  .filter(({job, at}) => isSent(job) && Number.isFinite(at) && now - at <= WEEK_MS && at <= now + 86400000).sort((a, b) => b.at - a.at).map(({job}) => job);

// Why (21 Dec 2026, Haystack QA): the employer receipt can arrive before the saved Applied row.
function syncingSent(list, jobs) {
  const saved = new Set(jobs.map(job => jobKeyOf(job.url)));
  return (list || []).filter(item => item.background?.state === 'receipt_confirmed' && !saved.has(jobKeyOf(item.url)));
}
const day = when => displayDate(new Date(when), {day: 'numeric', month: 'short'});
function sectionHead(title, count, tone) {
  const head = el('div', 'ready-group-head');
  head.append(el('h2', '', title), pill(String(count), tone));
  return head;
}
// Just sent (mockup states 1 and 6): the last 7 days, each with its stage (a reply the Gmail check recorded) or "Waiting for a reply".
function paintSent(jobs, moved, pending, words) {
  const box = $('ap-sent'), total = jobs.length + moved.length + pending.length;
  show(box, total > 0);
  if (!total) { box.replaceChildren(); return; }
  // Why (21 Dec 2026, owner via coordinator 27, A63/A65): the page moved on after Send, so it is probably sent; it says it was not confirmed and the person can say it was not sent. Never counted as confirmed.
  // Why (22 Dec 2026, owner via coordinator 27, A104: "clicking on a sent application should show the form filled"): a confirmed row opens the job's drawer on what was sent; one not confirmed yet opens its session, where the form is.
  const unconfirmed = moved.map(item => {
    const when = item.background.submittedAt;
    return {key: item.id, open: () => deps.open(item), title: words.titleOf?.(item) || '', why: [words.companyOf?.(item), when ? word('pressedAt', {date: day(when), time: new Date(when).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}) : ''].filter(Boolean).join(' · '),
      status: {text: word('notConfirmedYet'), tone: 'warn'}, actions: [{label: word('itWasNotSent'), kind: 'secondary', run: () => deps.notSent?.(item)}]};
  });
  const receipts = pending.map(item => ({key: item.url, open: () => deps.open(item), title: item.title || '', why: words.companyOf?.(item) || item.company || '',
    status: {text: word(item.background.receiptWriteFailed ? 'receiptSaveFailed' : 'receiptSaving'), tone: 'neutral'}, actions: []}));
  const rows = receipts.concat(unconfirmed, jobs.map(job => {
    const waiting = (job.stage || 'Applied') === 'Applied';   // a recorded confirmation is named like any stage, as in the job's drawer (A183)
    // A160: a sent job's Submitted page never opens beside a session's drawer, so the drawer closes first (a press on the backdrop reaches this row too).
    return {key: job.url, open: () => { closeDrawer(); deps.sentJob(job); }, title: job.title || '', why: word('sentLine', {company: companyOf(job), date: day(Date.parse(String(job.applied_on).slice(0, 10)))}).replace(/^\s*·\s*/, ''),   // no company known: the date alone
      status: waiting ? {text: word('waitingReply'), tone: 'neutral'} : {text: stageName(job.stage), tone: stageTone(job.stage)}, actions: []};
  }));
  const link = el('button', 'secondary small-btn ap-see-all', word('seeApplied'));
  link.addEventListener('click', () => deps.applied());
  box.replaceChildren(sectionHead(word('justSent'), total, 'good'), reviewList(rows, {joined: true}), link);   // "the last 7 days" is the Sent stage's lead
}

/** How many are in each stage: Needs you adds the unconfirmed Submits and Ready to send's "Needs you first" jobs (ready-tab.js keeps that count in shared.readyNeeds). */
export function pipelineCounts(list, stageOf) {
  const sent = justSent(shared.allJobs || []);
  return {filling: rowsOf(list, 'filling', stageOf).length, needs: rowsOf(list, 'needs', stageOf).length + unsureOf(list).length + (shared.readyNeeds || 0), sent: sent.length + movedOf(list).length + syncingSent(list, sent).length};
}
const countPill = (id, count) => { $(id).textContent = count ? String(count) : ''; show($(id), count > 0); };
// The first stage shown, until the person picks a tab: theirs to act on first, then what runs, then what is ready, then what went.
export const firstStage = (counts, ready = 0) => counts.needs ? 'needs' : counts.filling ? 'filling' : ready ? 'ready' : counts.sent ? 'sent' : 'filling';
function stageEmpty(stage) {
  const box = $('ap-stage-empty');
  const empty = stage === 'needs' ? emptyState({icon: 'check-circle', chip: '', title: pword('needsEmptyTitle'), text: pword('needsEmptyText')})
    // A342: "Nothing sent this week" only after a fresh list; before, the saved or fallback list may lack the sent dates, so it says it is loading.
    : stage === 'sent' ? (sentEmpty({fresh: !!shared.jobsFresh}) === 'loading' ? emptyState({icon: 'send', chip: '', title: t('pagesCommon.loading'), text: ''})
      : emptyState({icon: 'send', chip: '', title: pword('sentEmptyTitle'), text: pword('sentEmptyText'), actions: [{label: word('seeAppliedButton'), run: () => deps.applied()}]})) : null;
  box.replaceChildren(...(empty ? [empty] : []));
  show(box, !!empty);
}

/** Draws the stage shown (shared.applyingStage: 'filling', 'needs' or 'sent') and every stage's count. `list` = the Applying sessions; `words` = {titleOf, companyOf, stageOf} (session-log.js). */
export function paintApplying(list, words) {
  const counts = pipelineCounts(list, words.stageOf), stage = shared.applyingStage || 'filling', sent = justSent(shared.allJobs || []), moved = movedOf(list);
  countPill('pl-filling-count', counts.filling);
  countPill('pl-needs-count', counts.needs);
  countPill('pl-sent-count', counts.sent);
  document.dispatchEvent(new CustomEvent('pipeline-counts', {detail: counts}));
  $('ap-count').textContent = pword(`${stage}Lead`);
  const filling = stage === 'filling', needs = stage === 'needs';
  show($('ss-grid'), true);
  show($('ss-empty'), filling && !counts.filling && !applyingProgress(shared) && shared.applyBatch?.state !== 'check');   // Nothing in progress (mockup state 7) is the Filling stage's empty page
  show($('ap-now'), filling && counts.filling > 0);
  show($('ap-needs-sections'), needs && counts.needs > 0);   // its rows: session-log.js paintNeeds
  if (stage === 'sent') paintSent(sent, moved, syncingSent(list, sent), words); else show($('ap-sent'), false);
  stageEmpty(needs && !counts.needs ? 'needs' : stage === 'sent' && !counts.sent ? 'sent' : null);
  // Why (#4851): ready-tab.js can synchronously select a stage and repaint. Let that paint finish last.
  document.dispatchEvent(new CustomEvent('pipeline-first', {detail: firstStage(counts, shared.readyCount || 0)}));
}

/** The session drawer: open while a session is open from Applying; ✕, the backdrop, Esc, the Applying menu row or another page close it. */
export const drawerOpen = () => $('ss-drawer-layer')?.hidden === false;   // a test's small page has no drawer
/** Shows the drawer over Applying (pages/session-log.js openSession); already open: nothing. The toasts move beside it. */
export function openDrawer() {
  if (drawerOpen()) return;
  $('ss-drawer-layer').hidden = false;
  placeToasts();
}
/** Hides the drawer and unmarks the row it showed; already closed: nothing. */
export function closeDrawer() {
  if (!drawerOpen()) return;
  $('ss-drawer-layer').hidden = true;
  document.querySelectorAll('#ss-grid .ss-row.is-current').forEach(row => row.classList.remove('is-current'));
  placeToasts();
}
// Esc closes it, except inside Claude's terminal (Esc pauses Claude there) or when something above it took the key.
const escCloses = event => event.key === 'Escape' && !event.defaultPrevented && drawerOpen() && !event.target?.closest?.('.ss-terminal, dialog[open], .ui-menu');

// A160 (owner's live test of 0.9.89): a row of the Sent list is found too, so a press on it opens that job instead of only closing the drawer.
const sentUnder = node => { const item = node.closest?.('.review-item.is-openable'); return item?.closest?.('#ap-sent') ? item : null; };
/** -> the application's row (Applying list or Sent list) under a press on the drawer's backdrop, or null. `stack`: what lies under the pointer, top first (document.elementsFromPoint). */
export const rowUnder = stack => stack.map(node => node.closest?.('#ss-grid .ss-row:not(.is-job)') || sentUnder(node)).find(Boolean) || null;
// Why (19 Dec 2026, coordinator 27's QA of Applying): the backdrop covers the list, so a press on another row only closed the drawer and the row took a second press. A press on a row opens that row;
// on the row already shown, or anywhere else, it closes the drawer as before. Only the row itself, never a button on it: a dimmed button is not an offer.
// Why (22 Dec 2026, A105's neighbour, the owner on 0.9.85: "it blocked the tabs for me"): a press on a stage tab closes the drawer and shows that stage.
function backdropPress(event) {
  const stack = document.elementsFromPoint(event.clientX, event.clientY), row = rowUnder(stack), tab = tabUnder(stack);
  if (row && !row.classList.contains('is-current')) row.click(); else { closeDrawer(); tab?.click(); }
}

/** -> the Applying stage's tab under a press on the backdrop, or null. */
export const tabUnder = stack => stack.map(node => node.closest?.('[data-applying-tab]')).find(Boolean) || null;

/** Wires the Applying list's drawer and Applied jobs actions. */
export function init(given) {
  deps = {...deps, ...given};
  $('ss-drawer-close').addEventListener('click', closeDrawer);
  $('ss-drawer-backdrop').addEventListener('click', backdropPress);
  document.addEventListener('keydown', event => { if (escCloses(event)) closeDrawer(); });
  document.querySelector('.nav[data-view="sessions"]')?.addEventListener('click', closeDrawer);   // the menu's Applying is the list, not the last session
  onLeaveView('sessions', closeDrawer);
  $('ss-empty-applied').addEventListener('click', () => deps.applied());
}
