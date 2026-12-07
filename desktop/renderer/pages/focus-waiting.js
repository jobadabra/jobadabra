// Focus → Up next's two tabs (owner, 8 Dec 2026: "Put it inside the Up next card as two tabs: 'Your move (N)' (today's list, the default) and 'Waiting on them (N)'
// … Each conversation appears in exactly one tab. No separate 'in conversation' card."): the tab strip and the Waiting rows. Which conversations wait on them is
// jobs-view.js waitingOnThem (in conversation, no Up next item of yours). Was Jobs' "In conversation" fold. Guarded by test/unit/renderer/focus-waiting.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {isInbound} from '../origin.js';
import {waitingOnThem} from '../jobs-view.js';
import {nextStepOf, stageLabel} from '../jobs-board-rules.js';
import {stageName} from './page-labels.js';
import {shared} from './shared.js';
import {$, show} from './core.js';
import {openJobPanel} from './job-panel.js';

let tab = 'move', moveCount = 0, upNextItems = null, historyOn = () => false;   // null: Focus not read yet (or its read failed)

/** One conversation's row: its role, stage, who and next step; a click opens the job's page here (owner, 3 Dec 2026: never Notion). */
function waitingRow(job, mixed) {
  const li = Object.assign(el('li', 'focus-item tone-info'), {tabIndex: 0, role: 'button', title: t('pagesJobsFinal.openPage')});
  const round = el('span', 'focus-round');
  round.append(icon('chat'));
  const top = el('div', 'focus-top');
  top.append(el('span', 'focus-headline', job.title || t('pagesJobs.role')), pill(stageName(stageLabel(job.stage)) || t('pagesJobsFinal.recruiterLead'), 'info', {dot: true}));
  const meta = el('div', 'focus-meta muted small');
  const who = [job.company, job.via && job.via !== job.company ? t('pagesShortJobs.m200', {via: job.via}) : ''].filter(Boolean).join(' ');
  [who, mixed ? t(isInbound(job) ? 'pagesControlStatus.inbound' : 'pagesControlStatus.outbound') : '', nextStepOf(job) ? t('pagesShortJobs.m201', {nextStepOf: nextStepOf(job)}) : ''].filter(Boolean).forEach((part, i) => {
    if (i) meta.append(el('span', 'sep', '·'));
    meta.append(el('span', '', part));
  });
  const body = el('div', 'focus-body');
  body.append(top, meta);
  li.append(round, body);
  const open = () => openJobPanel(job);
  li.addEventListener('click', open);
  li.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
  return li;
}

/** Draw both tabs' counts and the shown tab. `items`: Up next's items (the Your move list) when Focus was read; leave it out to redraw on a jobs change. */
export function renderWaiting(items) {
  if (items) { upNextItems = items; moveCount = items.length; }
  // Until Up next is read, no tab can be told apart (Gitar on #4527): the strip and Waiting stay hidden, never "Your move (0)" with every chat under Waiting.
  const known = upNextItems !== null;
  show(document.querySelector('.focus-tabs'), known && !historyOn());   // History has no tabs
  const waiting = known ? waitingOnThem(shared.allJobs, upNextItems) : [];
  const mixed = waiting.some(isInbound) && !waiting.every(isInbound);   // a tag per row only tells something when both kinds are listed
  $('focus-waiting').replaceChildren(...waiting.map(job => waitingRow(job, mixed)));
  $('focus-tab-move').textContent = t('pagesDynamicFocusInterviews.yourMove', {count: moveCount});
  $('focus-tab-waiting').textContent = t('pagesDynamicFocusInterviews.waitingOnThem', {count: waiting.length});
  const onWaiting = known && tab === 'waiting' && !historyOn();   // History hides the tabs and their lists (Gitar on #4524: a redraw must not bring Waiting back over it)
  for (const [id, on] of [['focus-tab-move', !onWaiting], ['focus-tab-waiting', onWaiting]]) { $(id).classList.toggle('is-active', on); $(id).setAttribute('aria-selected', String(on)); }
  document.body.dataset.focusTab = onWaiting ? 'waiting' : 'move';   // style.css hides the Your move list, its empty line and count while Waiting shows
  show($('focus-waiting'), onWaiting);
  show($('focus-waiting-empty'), onWaiting && !waiting.length);
}

/** The tabs' clicks, and a redraw when the jobs list is read again (a stage changed). `isHistory`: whether Focus shows History instead (pages/focus.js). */
export function initWaiting(isHistory = historyOn) {
  historyOn = isHistory;
  $('focus-tab-move').addEventListener('click', () => { tab = 'move'; renderWaiting(); });
  $('focus-tab-waiting').addEventListener('click', () => { tab = 'waiting'; renderWaiting(); });
  document.addEventListener('menu:refresh', () => renderWaiting());   // pages/jobs.js: fired once the jobs are read
}
