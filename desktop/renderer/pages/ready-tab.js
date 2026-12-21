// Applying → Ready to send (owner, 13 Dec 2026: "put it as a new tab in the Applying screen"): the one place a check or a scheduled run ends, as four groups (renderer/ready-groups.js).
// Invariant: nothing here submits. Send opens the filled form in its drawer, where its own Submit is, so nobody sends answers they have not seen.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {emptyState} from '../page-parts.js';
import {askedHere} from '../apply-readiness-view.js';
import {readyCount, readyGroups, readyHeld} from '../ready-groups.js';
import {toastMessage} from './startup.js';
import {$, show} from './core.js';
import {shared} from './shared.js';
import {readOf} from './jobs-triage.js';
import {jobStep} from '../next-step.js';
import {stepAt} from './session-step.js';
import {rowOf} from './needs-list.js';
import {applicationMenu, jobMenu} from './session-menu.js';
import {savedApply} from './apply-settings.js';
import {closeDrawer} from './applying-page.js';
import {STAGES} from '../pipeline-stage.js';

const word = (key, values) => t(`pagesReadyTab.${key}`, values);
const STAGE_TABS = STAGES.map(({name}) => name);
const currentStage = () => shared.applyingStage || 'filling';
let picked = false, buttons = [], entries = [], deps = {sessions: () => [], open: {}};

/** A row's press that failed, said in a toast. */
const stepFailed = reason => toastMessage(word('actionFailed'), reason, null, 'bad');
/** One saved form's row (pages/needs-list.js), with the one step it waits on and the press that does it. */
function readyRow({session}) {
  const step = stepAt(session, 'ready'), job = shared.allJobs.find(each => each.url === session.url);
  return rowOf({key: session.id, step, fit: session.fit ?? job?.fit, title: session.title || '', company: session.company || '', logo: deps.logo(session), open: () => deps.open.session(session), press: (what, button) => deps.open.step(session, what, button), menu: () => applicationMenu(session), ending: !!session.cancelling}, stepFailed);
}
let drawnNeeds = '[]';
/** A checked job that waits for the person before it can start, as a row of Needs you (pages/needs-list.js): its step, and the press that does it. */
function needRowOf({job, read}) {
  const step = jobStep(read), run = step[0].startsWith('Answer') ? () => deps.open.answer(job, askedHere(read).first) : () => deps.open.apply(job);   // the Jobs row's own Apply: the saved mode, its confirmation and its daily limits
  return {key: job.url, step, fit: job.fit, title: job.title || '', company: job.company || '', logo: deps.logo(job), tell: t(`pagesApplying.${step[0] === 'Apply' ? 'onlyChecked' : 'readinessOnly'}`), open: () => deps.open.details(job), press: run, ending: deps.open.dismissing(job), menu: () => jobMenu({view: () => deps.open.view(job), cv: deps.open.cv(job), dismiss: () => deps.open.dismiss(job)})};
}
function readyCard(entries) {
  const card = el('section', 'card ready-group ap-now'), head = el('div', 'ready-group-head'), list = el('ol', 'ss-list');
  card.dataset.group = 'submit';
  head.append(el('h2', '', word('submitTitle')), pill(String(entries.length), 'warn'), el('span', 'muted', word('submitLead')));
  list.append(...entries.map(readyRow));
  card.append(head, list);
  return card;
}

// The pipeline (owner, 17 Dec 2026): what needs the person is one stage, so Ready to send keeps the forms filled ahead and the jobs waiting their turn; its "Needs you first"
// jobs are drawn under Needs you (#ap-needs-jobs) and its "Did you submit these?" sessions are Needs you's own section (applying-page.js), never twice.
// Why (owner, 18 Dec 2026, via coordinator 27, "Yes, build it (Recommended)"): Applying holds only jobs the person chose, and Ready to send only their saved, filled forms (readyCard draws the submit group alone); the jobs Check jobs
// only read ("Can be applied automatically", "waiting") stay on Jobs, where their read is the row's chip.
/** Draws the tab's count, the Needs you jobs, and the tab when it is the one shown. */
export function paintReady({repaint = false} = {}) {
  const checks = new Map((shared.allJobs || []).map(job => [job.url, job.check]));   // the row's stored check, for a row the Jobs page has not drawn yet
  const groups = readyGroups(shared.allJobs || [], deps.sessions(), url => readOf(url) || checks.get(url) || null, {allowIneligible: savedApply().allowIneligible});
  const count = readyCount(groups);
  $('ss-ready-count').textContent = count || '';
  show($('ss-ready-count'), count > 0);
  shared.readyCount = count;
  const needsJobs = groups.needs.filter(entry => entry.job);   // its sessions are Needs you's own rows (pipeline-stage.js): only the jobs not started come here
  const rows = needsJobs.map(entry => ({...needRowOf(entry), location: entry.job.location, code: entry.job.code}));
  const seen = JSON.stringify(rows.map(({key, step, line, fit, title, company, location, code, ending}) => [key, step, line, fit, title, company, location, code, ending]));
  shared.readyNeeds = rows.length;
  shared.needRows = rows;   // drawn in Needs you's sections by session-log.js, beside the applications
  entries = [...groups.submit, ...readyHeld(groups)];
  const needsChanged = seen !== drawnNeeds;
  drawnNeeds = seen;
  if (currentStage() === 'ready') paintReadyRows();
  if (needsChanged || repaint) document.dispatchEvent(new Event('applying-stage'));
}
function paintReadyRows() {
  $('ready-groups').replaceChildren(...(entries.length ? [readyCard(entries)]
    : [emptyState({icon: 'send', chip: word('emptyChip'), title: word('emptyTitle'), text: word('emptyText'), actions: [{label: word('checkJobs'), run: () => deps.open.check()}]})]));
}
let pending = false, jobListChanged = false;
/** Coalesces updates from one IPC response, so a batch of stored checks paints once. */
function paintSoon(event) {
  jobListChanged ||= event.type === 'jobs-list-loaded';
  if (pending) return;
  pending = true;
  queueMicrotask(() => {
    pending = false;
    const repaint = jobListChanged;
    jobListChanged = false;
    paintReady({repaint});
  });
}
/** Shows one stage of Applying and keeps that choice over the automatic first stage. */
export function showApplyingTab(name) {
  picked = true;
  showStage(name);
}
function showStage(name) {
  const tab = STAGE_TABS.includes(name) ? name : currentStage();
  const switching = tab !== currentStage();
  shared.applyingStage = tab;
  for (const node of buttons) {
    const selected = node.dataset.applyingTab === tab;
    node.classList.toggle('is-active', selected);
    node.setAttribute('aria-selected', String(selected));
    node.tabIndex = selected ? 0 : -1;
  }
  $('ss-apps').setAttribute('aria-labelledby', `ss-tab-${tab}`);
  show($('ss-apps'), tab !== 'ready');
  show($('ss-ready'), tab === 'ready');
  if (switching) closeDrawer();
  if (tab === 'ready') paintReadyRows();
  document.dispatchEvent(new Event('applying-stage'));
}
function tabKey(event, node) {
  const i = buttons.indexOf(node);
  const next = {ArrowLeft: (i + buttons.length - 1) % buttons.length, ArrowRight: (i + 1) % buttons.length, Home: 0, End: buttons.length - 1}[event.key];
  if (next === undefined) return;
  event.preventDefault();
  const target = buttons[next];
  target.focus();
  showApplyingTab(target.dataset.applyingTab);
}
/** `sessions()` gives the Applying list and `open` supplies its row and toolbar actions. */
export function init(given) {
  deps = given;
  buttons = [...document.querySelectorAll('[data-applying-tab]')];
  for (const node of buttons) {
    node.addEventListener('click', () => showApplyingTab(node.dataset.applyingTab));
    node.addEventListener('keydown', event => tabKey(event, node));
  }
  showStage(currentStage());
  $('ready-check').addEventListener('click', () => deps.open.check());
  $('ready-schedule').addEventListener('click', () => deps.open.schedule());
  document.addEventListener('session-opened', event => { if (event.detail?.stage) showApplyingTab(event.detail.stage); });   // an application opened from anywhere shows its stage
  // Until the person picks a tab, the first stage shown is theirs to act on, else what runs (applying-page.js firstStage).
  document.addEventListener('pipeline-first', event => { if (!picked && event.detail !== currentStage()) showStage(event.detail); });
  document.addEventListener('sessions-loaded', paintSoon);
  document.addEventListener('jobs-list-loaded', paintSoon);
  document.addEventListener('readiness-changed', paintSoon);
  document.addEventListener('ready-sending', paintSoon);   // a Submit pressed in a drawer: its row says Sending…
  // "Apply to jobs marked not eligible" decides who is in the groups (savedApply): its first read and every save draw them again (review of #4925).
  document.addEventListener('apply-settings-read', paintSoon);
  document.addEventListener('apply-saved', paintSoon);
  paintReady();
}
