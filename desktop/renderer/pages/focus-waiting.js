// Focus → Up next's two tabs (owner, 8 Dec 2026: "Put it inside the Up next card as two tabs: 'Your move (N)' (today's list, the default) and 'Waiting on them (N)'
// … Each conversation appears in exactly one tab. No separate 'in conversation' card."): the tab strip and the Waiting rows. Which conversations wait on them is
// jobs-view.js waitingOnThem (in conversation, no Up next item of yours, your message last or none: src/focus_state.py turns); theirTurn's join Your move. Was Jobs' "In conversation" fold. Guarded by test/unit/renderer/focus-waiting.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, moreButton, pill} from '../components.js';
import {badgeLabel} from '../badge-label.js';
import {icon} from '../icons.js';
import {isInbound} from '../origin.js';
import {theirTurn, turnOf, waitingOnThem} from '../jobs-view.js';
import {shortDay} from '../date.js';
import {nextStepOf, stageLabel} from '../jobs-board-rules.js';
import {stageName} from './page-labels.js';
import {shared} from './shared.js';
import {$, show} from './core.js';
import {openJobPanel} from './job-panel.js';
import {drawMove} from './schedule-needs-browser.js';
import {kept, keptOne} from '../view-memory.js';

let tab = keptOne('focus-tab', ['move', 'waiting']) || 'move', restored = tab === 'waiting', moveCount = 0, upNextItems = null, asked = [], turns = {}, historyOn = () => false, wayOut = null;   // null: Focus not read yet (or its read failed)

/** One conversation's row: its role, stage, who and next step; a click opens the job's page here (owner, 3 Dec 2026: never Notion). */
function waitingRow(job, mixed, turn) {
  const li = Object.assign(el('li', 'focus-item tone-info'), {tabIndex: 0, role: 'button', title: t('pagesJobsFinal.openPage')});
  const round = el('span', 'focus-round');
  round.append(icon('chat'));
  const top = el('div', 'focus-top');
  top.append(el('span', 'focus-headline', job.title || t('pagesJobs.role')), pill(stageName(stageLabel(job.stage)) || t('pagesJobsFinal.recruiterLead'), 'info', {dot: true}));
  const meta = el('div', 'focus-meta muted small');
  // A reply titled by its sender ("Reply from Fincruit", src/ai/opportunity.py) already names who: no "via Fincruit" after it.
  const via = job.via && job.via !== job.company && !String(job.title || '').includes(job.via) ? t('pagesShortJobs.m200', {via: job.via}) : '';
  const who = [job.company, via].filter(Boolean).join(' ');
  const wrote = turn?.at ? t(turn.last === 'theirs' ? 'pagesDynamicFocusInterviews.theyWroteOn' : 'pagesDynamicFocusInterviews.youWroteOn', {day: shortDay(turn.at)}) : '';
  [who, wrote, mixed ? t(isInbound(job) ? 'pagesControlStatus.inbound' : 'pagesControlStatus.outbound') : '', nextStepOf(job) ? t('pagesShortJobs.m201', {nextStepOf: nextStepOf(job)}) : ''].filter(Boolean).forEach((part, i) => {
    if (i) meta.append(el('span', 'sep', '·'));
    meta.append(el('span', '', part));
  });
  const body = el('div', 'focus-body');
  body.append(top, meta);
  li.append(round, body);
  const more = wayOut && job.url ? moreButton([wayOut(job)], t('pagesCommon.more')) : null;
  if (more) {   // its own press, never the row's: the row opens the job's page
    for (const type of ['click', 'keydown']) more.addEventListener(type, event => event.stopPropagation());
    const actions = el('div', 'focus-actions');
    actions.append(more);
    li.append(actions);
  }
  const open = () => openJobPanel(job);
  li.addEventListener('click', open);
  li.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
  return li;
}

/** Your move is empty while applications wait in Applying: one row with the sidebar's number that opens Needs you there. `on`: nothing else is listed. Returns whether it is shown. */
function drawNeeds(on) {
  const count = on ? shared.needsYou || 0 : 0, box = $('focus-needs');
  show(box, count > 0);
  if (!count) { box.replaceChildren(); return false; }
  const li = Object.assign(el('li', 'focus-item tone-warn'), {tabIndex: 0, role: 'button'}), round = el('span', 'focus-round'), body = el('div', 'focus-body');
  round.append(icon('send'));
  body.append(el('span', 'focus-headline', t('pagesPipeline.footNeeds', {count, shown: badgeLabel(count)})), el('div', 'focus-meta muted small', t('screenCommon.applying')));
  li.append(round, body);
  const open = () => document.dispatchEvent(new CustomEvent('open-applying-stage', {detail: 'needs'}));
  li.addEventListener('click', open);
  li.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
  box.replaceChildren(li);
  return true;
}
document.addEventListener('needs-you-changed', () => { if (upNextItems) renderWaiting(); });

/** Draw both tabs' counts and the shown tab. `items`: Up next's items (the Your move list) when Focus was read; leave it out to redraw on a jobs change.
 * `stillAsked`: the old messages Suggestions asks "Still interested?" about; they are in neither tab and no count (owner, 12 Dec 2026). */
export function renderWaiting(items, whoWroteLast, stillAsked = []) {
  if (items) { upNextItems = items; asked = stillAsked; moveCount = items.length; turns = whoWroteLast || {}; }
  // Until Up next is read, no tab can be told apart (Gitar on #4527): the strip and Waiting stay hidden, never "Your move (0)" with every chat under Waiting.
  const known = upNextItems !== null;
  show(document.querySelector('.focus-tabs'), known && !historyOn());   // History has no tabs
  const waiting = known ? waitingOnThem(shared.allJobs, [...upNextItems, ...asked], turns) : [];
  const yours = known ? theirTurn(shared.allJobs, [...upNextItems, ...asked], turns) : [];   // they wrote last and no item says so: your move all the same
  const listed = [...waiting, ...yours], mixed = listed.some(isInbound) && !listed.every(isInbound);   // a tag per row only tells something when both kinds are listed
  $('focus-waiting').replaceChildren(...waiting.map(job => waitingRow(job, mixed, turnOf(job, turns))));
  $('focus-their-turn').replaceChildren(...yours.map(job => waitingRow(job, mixed, turnOf(job, turns))));
  const blocked = drawMove($('focus-browser'), known && tab === 'move' && !historyOn());   // a schedule that cannot run without Jobadabra's browser
  $('focus-tab-move').textContent = t('pagesDynamicFocusInterviews.yourMove', {count: moveCount + yours.length + blocked});
  $('focus-tab-waiting').textContent = t('pagesDynamicFocusInterviews.waitingOnThem', {count: waiting.length});
  if (known && restored) { restored = false; if (!waiting.length) tab = 'move'; }   // the kept tab is empty now: today's default
  const onWaiting = known && tab === 'waiting' && !historyOn();   // History hides the tabs and their lists (Gitar on #4524: a redraw must not bring Waiting back over it)
  for (const [id, on] of [['focus-tab-move', !onWaiting], ['focus-tab-waiting', onWaiting]]) { $(id).classList.toggle('is-active', on); $(id).setAttribute('aria-selected', String(on)); }
  document.body.dataset.focusTab = onWaiting ? 'waiting' : 'move';   // style.css hides the Your move list, its empty line and count while Waiting shows
  show($('focus-waiting'), onWaiting);
  show($('focus-their-turn'), known && !onWaiting && !historyOn() && yours.length > 0);
  const needs = drawNeeds(known && !onWaiting && !historyOn() && !moveCount && !yours.length && !blocked);   // never "Nothing waits for you" beside the sidebar's "46 need you"
  if (known && !historyOn()) show($('focus-empty'), !moveCount && !yours.length && !blocked && !needs);   // their-turn chats are Your move's list too: no "Nothing waits for you" above them (Gitar on #4553)
  show($('focus-waiting-empty'), onWaiting && !waiting.length);
}

/** The tabs' clicks, and a redraw when the jobs list is read again (a stage changed). `isHistory`: whether Focus shows History instead (pages/focus.js). */
export function initWaiting(isHistory = historyOn, rowWayOut = wayOut) {
  historyOn = isHistory;
  wayOut = rowWayOut;
  $('focus-tab-move').addEventListener('click', () => { tab = 'move'; kept('focus-tab', tab); renderWaiting(); });
  $('focus-tab-waiting').addEventListener('click', () => { tab = 'waiting'; kept('focus-tab', tab); renderWaiting(); });
  document.addEventListener('browser-progress', () => renderWaiting());   // the download's share, and the row goes when the browser is there
  document.addEventListener('menu:refresh', () => renderWaiting());   // pages/jobs.js: fired once the jobs are read
}
