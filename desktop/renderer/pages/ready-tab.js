// Applying → Ready to send (owner, 13 Dec 2026: "put it as a new tab in the Applying screen"): the one place a check or a scheduled run ends, as four groups (renderer/ready-groups.js).
// Invariant: nothing here submits. Review opens the filled form on the Applications tab, where its own Submit is, so nobody sends answers they have not seen.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {emptyState, reviewList} from '../page-parts.js';
import {chipOf} from '../apply-triage-pick.js';
import {fixAllOf, readinessOf} from '../apply-readiness-view.js';
import {handedWords} from '../handed-words.js';
import {readyCount, readyGroups, readyHeld} from '../ready-groups.js';
import {$, show} from './core.js';
import {shared} from './shared.js';
import {readOf} from './jobs-triage.js';
import {toastMessage} from './startup.js';
import {readyPress} from '../ready-action.js';
import {readyLine} from '../pipeline-stage.js';
import {jobStep} from '../next-step.js';
import {sending} from '../ready-sending.js';
import {reviewStates} from './session-needs.js';
import {savedApply} from './apply-settings.js';

const WORDS = {unsure: 'warn', submit: 'good', auto: 'info', needs: 'warn', waiting: 'neutral'};   // each group's tone; its words are pagesReadyTab.<name>Title and <name>Lead
const word = (key, values) => t(`pagesReadyTab.${key}`, values);
let tab = 'filling', picked = false, deps = {sessions: () => [], open: {}};

const whoOf = ({title, company, fit}) => ({title: title || '', why: [company, Number.isFinite(fit) ? word('match', {fit}) : ''].filter(Boolean).join(' · ')});
// Each button's press, kept by its row and words (press-state.js): busy while it runs, across the tab's redraws; a failure says why in a toast.
const failed = reason => toastMessage(word('actionFailed'), reason, null, 'bad');
// A saved form's row says what it waits on once it left Ready (pipeline-stage.js readyLine: Sending…, its kept copy reopening, a question, a gone page); Needs you's says its hand-over.
function statusOf(name, session) {
  const line = name === 'submit' ? readyLine(session, {sending: sending(session.id), form: reviewStates.get(session.id)}) : name === 'needs' ? handedWords(session.background) : '';
  return line ? {text: line, tone: name === 'submit' ? 'info' : 'neutral'} : null;
}
function rowsOf(name, entries, lead) {
  const action = (label, run, job, key = job.url) => ({label, ...readyPress(`ready:${key}:${label}`, run, failed, t('pagesCommon.tryAgain')), primary: lead,
    aria: `${label}: ${[job.title, job.company].filter(Boolean).join(' · ')}`});
  return entries.map(({session, job, read}) => {
    if (session) return {key: session.id, ...whoOf({fit: shared.allJobs.find(each => each.url === session.url)?.fit, ...session}), status: statusOf(name, session),
      actions: [action(word('review'), () => deps.open.session(session), session, session.id)]};
    if (name === 'waiting') return {key: job.url, ...whoOf(job), actions: []};   // the app's own work: nothing to press
    const missing = name === 'needs' ? fixAllOf(readinessOf(read).todo) : null, blocked = readinessOf(read).blocked;
    const press = name === 'auto' ? action(word('apply'), () => deps.open.apply(job), job)
      : missing && !blocked ? action(word('answer'), () => deps.open.answer(job, missing.first), job) : action(word('openForm'), () => deps.open.form(job), job);
    return {key: job.url, ...whoOf(job), status: name === 'needs' ? {text: chipOf(read).detail, tone: 'neutral', title: chipOf(read).detail} : null, actions: [press]};
  });
}
let drawnNeeds = '[]';
/** A checked job that waits for the person before it can start, as a row of Needs you (pages/needs-list.js): its step, and the press that does it. */
function needRowOf({job, read}) {
  const step = jobStep(read), run = step[0].startsWith('Answer') ? () => deps.open.answer(job, fixAllOf(readinessOf(read).todo).first) : () => deps.open.form(job);
  return {key: job.url, step, fit: job.fit, title: job.title || '', company: job.company || '', press: run, line: step[0] === 'OpenForm' ? chipOf(read).detail : ''};
}
function groupCard(name, entries, lead) {
  const card = el('section', 'card ready-group'), head = el('div', 'ready-group-head');
  card.dataset.group = name;
  head.append(el('h2', '', word(`${name}Title`)), pill(String(entries.length), WORDS[name]), el('span', 'muted', word(`${name}Lead`)));
  card.append(head, reviewList(rowsOf(name, entries, lead), {joined: true}));
  return card;
}

// The pipeline (owner, 17 Dec 2026): what needs the person is one stage, so Ready to send keeps the forms filled ahead and the jobs waiting their turn; its "Needs you first"
// jobs are drawn under Needs you (#ap-needs-jobs) and its "Did you submit these?" sessions are Needs you's own section (applying-page.js), never twice.
// Why (owner, 18 Dec 2026, via coordinator 27, "Yes, build it (Recommended)"): Applying holds only jobs the person chose, and Ready to send only their saved, filled forms; the jobs Check jobs
// only read ("Can be applied automatically", "waiting") stay on Jobs, where their read is the row's chip.
const READY_HERE = ['submit'];
/** Draws the tab's count, the Needs you jobs, and the tab when it is the one shown. */
export function paintReady() {
  const checks = new Map((shared.allJobs || []).map(job => [job.url, job.check]));   // the row's stored check, for a row the Jobs page has not drawn yet
  const groups = readyGroups(shared.allJobs || [], deps.sessions(), url => readOf(url) || checks.get(url) || null, {allowIneligible: savedApply().allowIneligible});
  const count = readyCount(groups);
  $('ss-ready-count').textContent = count || '';
  show($('ss-ready-count'), count > 0);
  shared.readyCount = count;
  const needsJobs = groups.needs.filter(entry => entry.job);   // its sessions are Needs you's own rows (pipeline-stage.js): only the jobs not started come here
  const rows = needsJobs.map(needRowOf), seen = JSON.stringify(rows.map(({key, step, line, fit, title}) => [key, step, line, fit, title]));
  shared.readyNeeds = rows.length;
  shared.needRows = rows;   // drawn in Needs you's sections by session-log.js, beside the applications
  if (seen !== drawnNeeds) { drawnNeeds = seen; document.dispatchEvent(new Event('applying-stage')); }
  if (tab !== 'ready') return;
  groups.submit = [...groups.submit, ...readyHeld(groups)];   // a form from Ready to send that was handed back says what it waits on on its own row here (only forward)
  const names = READY_HERE.filter(name => groups[name].length);
  $('ready-groups').replaceChildren(...(names.length ? names.map((name, at) => groupCard(name, groups[name], at === 0))
    : [emptyState({icon: 'send', chip: word('emptyChip'), title: word('emptyTitle'), text: word('emptyText'), actions: [{label: word('checkJobs'), run: () => deps.open.check()}]})]));
}
let painting = false;   // a list read tells of every stored check in one go: one paint for all of them
const paintSoon = () => { if (painting) return; painting = true; setTimeout(() => { painting = false; paintReady(); }, 0); };
const STAGE_TABS = ['filling', 'needs', 'ready', 'sent'];
/** Shows one stage of Applying: 'filling', 'needs', 'ready' or 'sent' (another name: the stage shown last, else Filling). A tab press, ⌘K or a link that opens a stage is kept over the first stage chosen for the person (pipeline-first). */
export function showApplyingTab(name) {
  picked = true;
  showStage(name);
}
function showStage(name) {
  tab = STAGE_TABS.includes(name) ? name : shared.applyingStage || 'filling';
  if (tab !== 'ready') shared.applyingStage = tab;
  document.querySelectorAll('[data-applying-tab]').forEach(node => { const on = node.dataset.applyingTab === tab; node.classList.toggle('is-active', on); node.setAttribute('aria-selected', String(on)); });
  show($('ss-apps'), tab !== 'ready');
  show($('ss-ready'), tab === 'ready');
  paintReady();
  if (tab !== 'ready') document.dispatchEvent(new Event('applying-stage'));
}
/** `sessions()` gives the Applying list and `open` supplies its row and toolbar actions. */
export function init(given) {
  deps = given;
  document.querySelectorAll('[data-applying-tab]').forEach(node => node.addEventListener('click', () => showApplyingTab(node.dataset.applyingTab)));
  $('ready-check').addEventListener('click', () => deps.open.check());
  $('ready-schedule').addEventListener('click', () => deps.open.schedule());
  document.addEventListener('session-opened', event => { if (event.detail?.stage) showApplyingTab(event.detail.stage); });   // an application opened from anywhere shows its stage
  // Until the person picks a tab, the first stage shown is theirs to act on, else what runs (applying-page.js firstStage).
  document.addEventListener('pipeline-first', event => { if (!picked && event.detail !== tab) showStage(event.detail); });
  document.addEventListener('sessions-loaded', paintSoon);
  document.addEventListener('readiness-changed', paintSoon);
  document.addEventListener('ready-sending', paintSoon);   // a Submit pressed in a drawer: its row says Sending…
  // "Apply to jobs marked not eligible" decides who is in the groups (savedApply): its first read and every save draw them again (review of #4925).
  document.addEventListener('apply-settings-read', paintSoon);
  document.addEventListener('apply-saved', paintSoon);
  paintReady();
}
