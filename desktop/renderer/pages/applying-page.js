// Applying's sections and drawer (owner, 17 Dec 2026, mockup "Applying screen states" 1-7): the count line, Did you submit these?, Just sent, and the session drawer.
// Applying now's rows (#ss-list) stay session-log.js's; this file draws what is around them. Its buttons are the app's own (deps from app.js): nothing here submits.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {date as displayDate} from '../../i18n/format.js';
import {el, pill} from '../components.js';
import {reviewList} from '../page-parts.js';
import {confirmPopup} from '../own-popup.js';
import {pressedUnsure} from '../ready-groups.js';
import {isSent} from '../jobs-view.js';
import {stageTone} from '../jobs-board-rules.js';
import {stageName} from './page-labels.js';
import {placeToasts} from '../toast-place.js';
import {onLeaveView} from './view-leave.js';
import {shared} from './shared.js';
import {$, show} from './core.js';
import {sessionDay} from '../session-time.js';

const word = (key, values) => t(`pagesApplying.${key}`, values);
export const WEEK_MS = 7 * 24 * 3600 * 1000;
const FIRST = 3;   // "Did you submit these?" shows three, then "Show N more"
let deps = {sent: async () => false, notSent: async () => {}, open: () => {}, applied: () => {}};
let unsureAll = false;

/** Submit was pressed and no confirmation came back (ready-groups.js pressedUnsure): the person says whether it went. -> those sessions of the Applying list (none for a missing list). */
export const unsureOf = list => (list || []).filter(item => pressedUnsure(item.background));
/** The Applying list's other sessions, drawn under Applying now (none for a missing list). */
export const nowOf = list => (list || []).filter(item => !pressedUnsure(item.background));
/** Jobs sent in the last 7 days (the Applied card's own rule, jobs-view.js isSent), newest first. */
export const justSent = (jobs, now = Date.now()) => (jobs || []).map(job => ({job, at: Date.parse(String(job.applied_on || '').slice(0, 10))}))
  .filter(({job, at}) => isSent(job) && Number.isFinite(at) && now - at <= WEEK_MS && at <= now + 86400000).sort((a, b) => b.at - a.at).map(({job}) => job);
/** "2 in progress · 1 to confirm · 3 sent this week": the parts that are not zero, or the page's lead when all are. */
export function countLine({now = 0, unsure = 0, sent = 0}) {
  const parts = [now && word('inProgress', {count: now}), unsure && word('toConfirm', {count: unsure}), sent && word('sentWeek', {count: sent})].filter(Boolean);
  return parts.length ? parts.join(' · ') : word('lead');
}

const day = when => displayDate(new Date(when), {day: 'numeric', month: 'short'});
function sectionHead(title, count, tone, extra = []) {
  const head = el('div', 'ready-group-head');
  head.append(el('h2', '', title), pill(String(count), tone), ...extra);
  return head;
}
// Did you submit these? (mockup state 1): Yes, applied / No, not sent on each, Mark all as applied for the lot, three shown first.
function paintUnsure(items, {titleOf, companyOf}) {
  const box = $('ap-unsure');
  show(box, items.length > 0);
  if (!items.length) { box.replaceChildren(); return; }
  const all = el('button', 'secondary small-btn ap-mark-all', word('markAll'));
  all.addEventListener('click', () => markAll(items, all));
  const shown = unsureAll ? items : items.slice(0, FIRST);
  const rows = shown.map(item => ({key: item.id, title: titleOf(item),
    why: word('openedLine', {company: companyOf(item), date: day(item.startedAt || Date.now())}),
    actions: [{label: word('yesApplied'), primary: true, run: () => deps.sent(item, sessionDay(item.startedAt))}, {label: word('notSent'), run: () => deps.notSent(item)}]}));
  const list = reviewList(rows, {joined: true});
  for (const node of list.querySelectorAll('.review-item')) opensOnPress(node, items.find(item => item.id === node.dataset.key));
  const parts = [sectionHead(word('unsureTitle'), items.length, 'warn', [all]), el('p', 'muted small ap-lead', word('unsureLead')), list];
  if (items.length > shown.length) {
    const more = el('button', 'secondary small-btn ap-more', word('showMore', {count: items.length - shown.length}));
    more.addEventListener('click', () => { unsureAll = true; paintUnsure(items, {titleOf, companyOf}); });
    parts.push(more);
  }
  box.replaceChildren(...parts);
}
// A press on the row (not on its buttons) opens it in the drawer, where "Did you send this application?" asks with the date (mockup state 5).
function opensOnPress(node, item) {
  if (!item) return;
  node.classList.add('ap-opens');
  Object.assign(node, {tabIndex: 0, title: word('openOne')});
  node.addEventListener('click', event => { if (!event.target.closest('button')) deps.open(item); });
  node.addEventListener('keydown', event => { if (event.target === node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); deps.open(item); } });
}
// One question for the lot (own-popup.js confirmPopup), then each one's own "Yes, applied" in turn; a failure keeps its row (markSubmitted says why).
async function markAll(items, button) {
  if (!await confirmPopup(word('markAllAsk', {count: items.length}), word('markAll'), {popup: 'mark-all-applied'})) return;
  button.disabled = true;
  for (const item of items) await deps.sent(item, sessionDay(item.startedAt));
  button.disabled = false;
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
  box.replaceChildren(sectionHead(word('justSent'), jobs.length, 'good', [el('span', 'muted', word('lastWeek'))]), reviewList(rows, {joined: true}), link);
}

/** Draws everything on Applying but Applying now's rows. `list` = the Applying sessions; `words` = {titleOf, companyOf} (sessions.js). */
export function paintApplying(list, words) {
  const unsure = unsureOf(list), now = nowOf(list), sent = justSent(shared.allJobs || []);
  $('ap-count').textContent = countLine({now: now.length, unsure: unsure.length, sent: sent.length});
  $('ap-now-count').textContent = String(now.length);
  show($('ap-now'), now.length > 0);
  paintUnsure(unsure, words);
  paintSent(sent);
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
  document.querySelectorAll('#ss-list .ss-row.is-current').forEach(row => row.classList.remove('is-current'));
  placeToasts();
}
// Esc closes it, except inside Claude's terminal (Esc pauses Claude there) or when something above it took the key.
const escCloses = event => event.key === 'Escape' && !event.defaultPrevented && drawerOpen() && !event.target?.closest?.('.ss-terminal, dialog[open], .ui-menu');

/** `given` = {sent(item), notSent(item), open(item), applied()}: what each button starts (app.js), so this page imports no other page. */
export function init(given) {
  deps = {...deps, ...given};
  $('ss-drawer-close').addEventListener('click', closeDrawer);
  $('ss-drawer-backdrop').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', event => { if (escCloses(event)) closeDrawer(); });
  document.querySelector('.nav[data-view="sessions"]')?.addEventListener('click', closeDrawer);   // the menu's Applying is the list, not the last session
  onLeaveView('sessions', closeDrawer);
  document.addEventListener('session-drawer-open', () => { if ($('ss-more').firstChild) openDrawer(); });   // ⌘K Cancel all: its ⋯ is in the drawer's footer (pages/nav.js)
  $('ss-empty-applied').addEventListener('click', () => deps.applied());
}
