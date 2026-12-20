// Applying's sections and drawer (owner, 17 Dec 2026, mockup "Applying screen states" 1-7): the count line, Did you submit these?, Just sent, and the session drawer.
// Applying now's rows (#ss-list) stay session-log.js's; this file draws what is around them. Its buttons are the app's own (deps from app.js): nothing here submits.
import '../../i18n/screens-pages.js';
import {applyingProgress} from '../batch-card.js';
import {t} from '../../i18n/index.js';
import {date as displayDate} from '../../i18n/format.js';
import {el, pill} from '../components.js';
import {emptyState, reviewList} from '../page-parts.js';
import {pressedUnsure, wasReady} from '../ready-groups.js';
import {isSent} from '../jobs-view.js';
import {stageTone} from '../jobs-board-rules.js';
import {stageName} from './page-labels.js';
import {placeToasts} from '../toast-place.js';
import {onLeaveView} from './view-leave.js';
import {shared} from './shared.js';
import {$, show} from './core.js';

const word = (key, values) => t(`pagesApplying.${key}`, values);
export const WEEK_MS = 7 * 24 * 3600 * 1000;
const FIRST = 3;
let deps = {open: () => {}, applied: () => {}};
let unsureAll = false;

/** Submit was pressed and no confirmation came back (ready-groups.js pressedUnsure): the person says whether it went. -> those sessions of the Applying list (none for a missing list). */
export const unsureOf = list => (list || []).filter(item => pressedUnsure(item.background) && !wasReady(item.background));   // one from Ready to send asks it on Ready to send's own row (only forward)
/** The Applying list's other sessions, drawn under Applying now (none for a missing list). */
export const nowOf = list => (list || []).filter(item => !pressedUnsure(item.background));
/**
 * The rows of one stage drawn as session rows ('filling' or 'needs'); a Submit pressed unconfirmed is under Did you submit these? instead. `stageOf` comes from
 * session-log.js, which knows each Chrome tab (session-needs.js), so this page does not import it (no import cycle).
 */
export const rowsOf = (list, stage, stageOf) => nowOf(list).filter(item => stageOf(item) === stage);
const pword = (key, values) => t(`pagesPipeline.${key}`, values);
/** Jobs sent in the last 7 days (the Applied card's own rule, jobs-view.js isSent), newest first. */
export const justSent = (jobs, now = Date.now()) => (jobs || []).map(job => ({job, at: Date.parse(String(job.applied_on || '').slice(0, 10))}))
  .filter(({job, at}) => isSent(job) && Number.isFinite(at) && now - at <= WEEK_MS && at <= now + 86400000).sort((a, b) => b.at - a.at).map(({job}) => job);

const day = when => displayDate(new Date(when), {day: 'numeric', month: 'short'});
function sectionHead(title, count, tone) {
  const head = el('div', 'ready-group-head');
  head.append(el('h2', '', title), pill(String(count), tone));
  return head;
}
// Why (18 Dec 2026, QA N07): an unconfirmed send needs its own evidence before the person records what happened.
function paintUnsure(items, {titleOf, companyOf}) {
  const box = $('ap-unsure');
  show(box, items.length > 0);
  if (!items.length) { box.replaceChildren(); return; }
  const shown = unsureAll ? items : items.slice(0, FIRST);
  const label = word('verifyOutcome');
  const rows = shown.map(item => ({key: item.id, title: titleOf(item),
    why: [companyOf(item), word('noReceipt')].filter(Boolean).join(' · '),
    actions: [{label, aria: `${label}: ${titleOf(item)}`, primary: true, run: () => deps.open(item)}]}));
  const list = reviewList(rows, {joined: true});
  for (const node of list.querySelectorAll('.review-item')) opensOnPress(node, items.find(item => item.id === node.dataset.key));
  const parts = [sectionHead(word('unsureTitle'), items.length, 'warn'), el('p', 'muted small ap-lead', word('unsureLead')), list];
  if (items.length > shown.length) {
    const more = el('button', 'secondary small-btn ap-more', word('showMore', {count: items.length - shown.length}));
    more.addEventListener('click', () => { unsureAll = true; paintUnsure(items, {titleOf, companyOf}); });
    parts.push(more);
  }
  box.replaceChildren(...parts);
}
// A press on the row also opens the verification drawer.
function opensOnPress(node, item) {
  if (!item) return;
  node.classList.add('ap-opens');
  Object.assign(node, {tabIndex: 0, title: word('verifyOutcome')});
  node.addEventListener('click', event => { if (!event.target.closest('button')) deps.open(item); });
  node.addEventListener('keydown', event => { if (event.target === node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); deps.open(item); } });
}
// Just sent (mockup states 1 and 6): the last 7 days, each with its stage (a reply the Gmail check recorded) or "Waiting for a reply".
function paintSent(jobs) {
  const box = $('ap-sent');
  show(box, jobs.length > 0);
  if (!jobs.length) { box.replaceChildren(); return; }
  const rows = jobs.map(job => {
    const waiting = ['Applied', 'Confirmation received'].includes(job.stage || 'Applied');
    return {key: job.url, title: job.title || '', why: word('sentLine', {company: job.company || '', date: day(Date.parse(String(job.applied_on).slice(0, 10)))}).replace(/^\s*·\s*/, ''),   // no company known: the date alone
      status: waiting ? {text: word('waitingReply'), tone: 'neutral'} : {text: stageName(job.stage), tone: stageTone(job.stage)}, actions: []};
  });
  const link = el('button', 'secondary small-btn ap-see-all', word('seeApplied'));
  link.addEventListener('click', () => deps.applied());
  box.replaceChildren(sectionHead(word('justSent'), jobs.length, 'good'), reviewList(rows, {joined: true}), link);   // "the last 7 days" is the Sent stage's lead
}

/** How many are in each stage: Needs you adds the unconfirmed Submits and Ready to send's "Needs you first" jobs (ready-tab.js keeps that count in shared.readyNeeds). */
export function pipelineCounts(list, stageOf) {
  return {filling: rowsOf(list, 'filling', stageOf).length, needs: rowsOf(list, 'needs', stageOf).length + unsureOf(list).length + (shared.readyNeeds || 0), sent: justSent(shared.allJobs || []).length};
}
const countPill = (id, count) => { $(id).textContent = count ? String(count) : ''; show($(id), count > 0); };
// The first stage shown, until the person picks a tab: theirs to act on first, then what runs, then what is ready, then what went.
export const firstStage = (counts, ready = 0) => counts.needs ? 'needs' : counts.filling ? 'filling' : ready ? 'ready' : counts.sent ? 'sent' : 'filling';
function stageEmpty(stage) {
  const box = $('ap-stage-empty');
  const empty = stage === 'needs' ? emptyState({icon: 'check-circle', chip: '', title: pword('needsEmptyTitle'), text: pword('needsEmptyText')})
    : stage === 'sent' ? emptyState({icon: 'send', chip: '', title: pword('sentEmptyTitle'), text: pword('sentEmptyText'), actions: [{label: word('seeAppliedButton'), run: () => deps.applied()}]}) : null;
  box.replaceChildren(...(empty ? [empty] : []));
  show(box, !!empty);
}

/** Draws the stage shown (shared.applyingStage: 'filling', 'needs' or 'sent') and every stage's count. `list` = the Applying sessions; `words` = {titleOf, companyOf, stageOf} (session-log.js). */
export function paintApplying(list, words) {
  const counts = pipelineCounts(list, words.stageOf), stage = shared.applyingStage || 'filling', unsure = unsureOf(list), sent = justSent(shared.allJobs || []);
  countPill('pl-filling-count', counts.filling);
  countPill('pl-needs-count', counts.needs);
  countPill('pl-sent-count', counts.sent);
  document.dispatchEvent(new CustomEvent('pipeline-counts', {detail: counts}));
  $('ap-count').textContent = pword(`${stage}Lead`);
  const filling = stage === 'filling', needs = stage === 'needs';
  show($('ss-grid'), true);
  show($('ss-empty'), filling && !counts.filling && !applyingProgress(shared) && shared.applyBatch?.state !== 'check');   // Nothing in progress (mockup state 7) is the Filling stage's empty page
  show($('ap-now'), filling && counts.filling > 0);
  show($('ap-needs'), needs && rowsOf(list, 'needs', words.stageOf).length > 0);
  show($('ap-needs-jobs'), needs);
  if (needs) paintUnsure(unsure, words); else show($('ap-unsure'), false);
  if (stage === 'sent') paintSent(sent); else show($('ap-sent'), false);
  stageEmpty(needs && !counts.needs ? 'needs' : stage === 'sent' && !sent.length ? 'sent' : null);
  // Why (#4851): ready-tab.js can synchronously select a stage and repaint. Let that paint finish last.
  document.dispatchEvent(new CustomEvent('pipeline-first', {detail: firstStage(counts, shared.readyCount || 0)}));
}

/** The session drawer: open while a session is open from Applying; ✕, the backdrop, Esc, the Applying menu row or another page close it. */
export const drawerOpen = () => !$('ss-drawer-layer').hidden;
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

/** -> the list row (or verification row) under a press on the drawer's backdrop, or null. `stack`: what lies under the pointer, top first (document.elementsFromPoint). */
export const rowUnder = stack => stack.map(node => node.closest?.('#ss-grid :is(.ss-row, .ap-opens)')).find(Boolean) || null;
// Why (19 Dec 2026, coordinator 27's QA of Applying): the backdrop covers the list, so a press on another row only closed the drawer and the row took a second press. A press on a row opens that row;
// on the row already shown, or anywhere else, it closes the drawer as before. Only the row itself, never a button on it: a dimmed button is not an offer.
function backdropPress(event) {
  const row = rowUnder(document.elementsFromPoint(event.clientX, event.clientY));
  if (row && !row.classList.contains('is-current')) row.click(); else closeDrawer();
}

/** Wires the Applying list's drawer and Applied jobs actions. */
export function init(given) {
  deps = {...deps, ...given};
  $('ss-drawer-close').addEventListener('click', closeDrawer);
  $('ss-drawer-backdrop').addEventListener('click', backdropPress);
  document.addEventListener('keydown', event => { if (escCloses(event)) closeDrawer(); });
  document.querySelector('.nav[data-view="sessions"]')?.addEventListener('click', closeDrawer);   // the menu's Applying is the list, not the last session
  onLeaveView('sessions', closeDrawer);
  document.addEventListener('session-drawer-open', () => { if ($('ss-more').firstChild) openDrawer(); });   // ⌘K Cancel all: its ⋯ is in the drawer's footer (pages/nav.js)
  $('ss-empty-applied').addEventListener('click', () => deps.applied());
}
