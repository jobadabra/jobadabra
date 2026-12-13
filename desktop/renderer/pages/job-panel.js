// Jobs → a job's drawer (owner's boards, 10 Oct 2026): a right-side overlay over the unchanged list or board, between the title bar and the
// bottom bars, with a fixed header (ring, title, previous / next, expand, close), the nine tabs (Overview, Match, Description, Application, Documents,
// Interviews, Review, Messages, Timeline) and the tab's content scrolling on its own. The page is read from the store (IPC jobPage,
// lib/job-page-handlers.js), so it is the same on every store. It shares one overlay slot with Recent activity (renderer/overlay-slot.js):
// opening one closes the other, and a job opened from a run says "Back to Recent activity". Opening it never resizes the list.
// Parts: job-drawer/ (header, tabs, parts, one file per tab). Pure words: renderer/job-page-view.js. Guards: test/unit/renderer/job-drawer.test.js,
// test/unit/renderer/job-panel.test.js, test/unit/renderer/job-page-view.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {pageParts, tabKey, TABS} from '../job-page-view.js';
import {claimOverlay, registerOverlay, releaseOverlay, reopenOverlay} from '../overlay-slot.js';
import {drawerHeader} from '../job-drawer/header.js';
import {button, skeleton, stateCard} from '../job-drawer/parts.js';
import {BODIES} from '../job-drawer/tabs-body.js';
import {tabStrip} from '../job-drawer/tabs.js';
import {forgetPractice} from '../job-drawer/application-practice.js';
import {forgetCredentials} from '../job-drawer/application-readiness.js';
import {$} from './core.js';
import {shared} from './shared.js';
import {plainError} from '../run-warnings.js';
import {readOf} from './jobs-triage.js';
import {canRescore} from '../job-row-model.js';
import {ringPress} from './rescore-run.js';
import {jobHint, lookAtJob} from './feature-hints.js';

const state = {url: '', job: null, page: null, stage: 'none', restError: '', tab: 'overview', tabs: new Map(), expanded: false, asked: 0, back: null};
export const panelUrl = () => state.url;
const pressOf = job => (canRescore(job) && shared.rescoreJob ? ringPress(job, shared.rescoreJob) : null);   // this job's own Re-score
shared.panelJob = () => (state.url ? state.job : null);   // ⌘K's commands about the open job (pages/nav.js)

// The jobs on screen, in order (the list's rows or the board's cards): what previous / next walk through.
const shownUrls = () => [...document.querySelectorAll(`${$('jobs-board').hidden ? '#jobs-body .job-row' : '#jobs-board .board-card'}[data-url]`)]
  .map(node => node.dataset.url).filter(Boolean);

function neighbour(step) {
  const urls = shownUrls(), at = urls.indexOf(state.url) + step;
  const url = urls[at];
  return url && (shared.allJobs || []).find(job => job.url === url);
}

function footer(job, page) {
  const bar = el('footer', 'jd-foot');
  bar.append(button(t('pagesJobs.openPosting'), () => window.pilot.openExternal(job.url)));
  const press = pressOf(job);
  if (press) bar.append(Object.assign(button(press.label, press.run), {disabled: press.busy, title: press.tip}));
  return bar;
}

// The next-interview bar's Prepare: the interview prep dialog (pages/prep.js, as Focus opens it) for this job's application. Loaded when asked: prep.js opens this panel.
async function prepare() {
  const {job, page} = state;
  const {openPrep} = await import('./prep.js');
  openPrep({page_id: page.app.id, job: job.title, company: job.company, via: '', url: job.url, notion_url: job.notion_url || '', badge: ''});
}

// The hints' two doors (pages/feature-hints.js): the Documents tab's own Tailor button, and the CV check the job's More menu opens (loaded when asked).
function tailor() {
  pick('documents');
  $('job-panel').querySelector('.jd-body [data-feature="tailor"]')?.click();   // not drawn yet: the person lands on the tab that has it
}
async function checkCv() {
  const {job} = state, {openMatchCheck} = await import('./match-check.js');
  openMatchCheck(job, {tailor});
}

function pick(key) {
  state.tab = key;
  state.tabs.set(state.url, key);
  draw();
}

function draw() {
  const {job, page} = state, panel = $('job-panel');
  const urls = shownUrls(), index = urls.indexOf(state.url);
  const head = drawerHeader(job, page, {
    at: index < 0 ? null : {index, total: urls.length}, expanded: state.expanded, read: readOf(state.url), press: pressOf(job),
    back: state.back && {label: state.back.label, run: goBack},
    on: {prev: () => go(-1), next: () => go(1), interviews: () => pick('interviews'), prepare: prepare, expand: () => { state.expanded = !state.expanded; draw(); }, close: closeJobPanel},
  });
  panel.classList.toggle('is-expanded', state.expanded);
  const tabs = tabStrip(TABS, state.tab, pick);
  const body = el('div', 'jd-body');
  const failed = page?.error || state.restError;
  if (page?.error) {
    body.append(stateCard({icon: 'alert', tone: 'bad', title: t('pagesJobs.readFailed'), text: plainError(page.error),
      actions: [button(t('pagesCommon.retry'), () => load(job))]}));   // Retry only after a failure
  } else if (state.tab === 'overview' && (state.stage !== 'none' || job.fit != null)) {
    // The Overview reads the list row's own facts first (matchView), so it is drawn at once; the store's answer only adds to it.
    body.append(...BODIES.overview({job, page: page || {}, parts: pageParts(page || {}), close: closeJobPanel, pick, reload: () => load(job)}, draw));
  } else if (state.stage !== 'full') {
    if (failed) body.append(stateCard({icon: 'alert', tone: 'bad', title: t('pagesJobs.readFailed'), text: state.restError, actions: [button(t('pagesCommon.retry'), () => load(job))]}));
    else body.append(...skeleton());
  } else body.append(...BODIES[state.tab]({job, page, parts: pageParts(page), press: pressOf(job), close: closeJobPanel, pick, reload: () => load(job)}, draw));
  body.prepend(...jobHint(job, {tailor, check: checkCv}));
  panel.replaceChildren(head, tabs, body, footer(job, page));
  panel.setAttribute('aria-label', t('pagesDynamicJobs.m214', {"title": job.title}));
}

function go(step) {
  const next = neighbour(step);
  if (next) openJobPanel(next);
}

// The page arrives in three reads (job-page-handlers.js): core (the header and the Overview), rest (the other tabs), files (screenshots and documents,
// downloaded, so last). Each one redraws; a later click wins (state.asked).
async function load(job) {
  state.page = null;
  state.stage = 'none';
  state.restError = '';
  draw();
  const asked = ++state.asked;
  const current = () => asked === state.asked && state.url === job.url;
  const ask = (name, ...args) => window.pilot[name](job.url, ...args).catch(error => ({error: error.message}));
  const core = await ask('jobPageCore');
  if (!current()) return;
  if (core?.error) { state.page = core; draw(); return; }
  state.page = {...core, sections: {}, kit: null, events: [], files: [], interviews: []};
  state.stage = core.app ? 'core' : 'full';   // no application: nothing more to read
  draw();
  if (!core.app) return;
  const rest = await ask('jobPageRest', core.app.id);
  if (!current()) return;
  if (rest?.error) { state.restError = rest.error; draw(); return; }
  state.page = {...state.page, ...rest};
  state.stage = 'full';
  draw();
  const files = await ask('jobPageFiles', core.app.id);
  if (!current() || !Array.isArray(files)) return;   // screenshots that fail to read are left out, never a failed page
  state.page = {...state.page, files};
  draw();
}

// Opens (or switches) the drawer on a job; `tab` picks a tab (a kit chip opens Application, the score ring's "Open full details" Match);
// the same job keeps the tab it was on.
export async function openJobPanel(job, tab = '') {
  const displaced = claimOverlay('job');
  if (displaced) state.back = {name: displaced, label: displaced === 'activity' ? t('pagesJobs.recentActivity') : displaced};
  else if (!state.url) state.back = null;
  state.job = job;
  state.url = job.url;
  forgetCredentials();   // a sign-in saved in Settings since the drawer last opened shows on Account / Credentials
  forgetPractice(job.url);   // a Submit caught since the drawer last closed shows (practice run only; nothing is cached otherwise)
  state.tab = tab ? tabKey(tab) : state.tabs.get(job.url) || 'overview';
  $('job-drawer-layer').hidden = false;
  for (const row of document.querySelectorAll('.job-row, .board-card')) row.classList.toggle('is-selected', row.dataset.url === job.url);
  void lookAtJob(job, draw);
  await load(job);
}

export function closeJobPanel() {
  if (!state.url) return;
  state.url = '';
  state.asked++;
  releaseOverlay('job');
  $('job-drawer-layer').hidden = true;
  for (const row of document.querySelectorAll('.job-row.is-selected, .board-card.is-selected')) row.classList.remove('is-selected');
}

function goBack() {
  const name = state.back?.name;
  closeJobPanel();
  state.back = null;
  if (name) reopenOverlay(name);
}

registerOverlay('job', {close: closeJobPanel, open: () => state.job && openJobPanel(state.job)});
// The open job's own Re-score started or ended: its ring turns, then shows the number the list now holds. Only that job's, so nothing typed in the drawer is redrawn for another one's.
document.addEventListener('rescore-state', event => {
  if (!state.url || event.detail?.job !== state.url) return;
  state.job = (shared.allJobs || []).find(job => job.url === state.url) || state.job;
  if (canRescore(state.job) && ringPress(state.job).busy) draw();
  else void load(state.job);   // the tabs' parts and reasons are the new score's too
});
$('job-drawer-backdrop').addEventListener('click', closeJobPanel);
document.addEventListener('keydown', event => { if (event.key === 'Escape' && state.url && !event.defaultPrevented) closeJobPanel(); });
