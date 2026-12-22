// Hands the rows of Applying, as the window reads them, to the checks of states that cannot be (state-checks.js) and what they find to the app's one reporter (lib/problem-report.js), at every refresh of the list and every 15 s.
// It draws nothing and changes nothing. Only the check, its code, the seconds and the session's own id cross to the app; the id stays on this computer. Guard: desktop/integration/app/state-watch.test.js.
import {pipelineStage} from '../pipeline-stage.js';
import {pressedUnsure} from '../ready-groups.js';
import {sending} from '../ready-sending.js';
import {formCounts} from '../session-summary.js';
import {AGAIN_MS, IDLE_MS, createStateChecks} from '../state-checks.js';
import {isLive} from '../session-state.js';
import {factsOf, stepAt, workOf} from './session-step.js';
import {applyStarting} from './jobs-apply-row.js';
import {pageKey} from './jobs.js';
import {formGone, formReady, formShown, pausedTab, sessionList, sessionsFromCache} from './sessions.js';
import {shared} from './shared.js';
import {t} from '../../i18n/index.js';
import {createProblemAsk} from './problem-ask.js';
import {reportApplication} from './report.js';
import {toastMessage} from './startup.js';

/** One session as its rows show it: its Applying row's stage and step, the step its Jobs row says, and whether that row asks "Was it sent?" (pages/jobs-render.js asks a job at Applying whose own application does not lead its row). */
function rowOf(item, jobs) {
  const facts = factsOf(item), stage = pipelineStage(item, formGone, formReady(item), pausedTab(item), formShown(item)), job = jobs.get(pageKey(item.url)), atWork = job && workOf(job, item, {starting: applyStarting(job.url)});
  const atApplying = job?.stage === 'Applying', step = stepAt(item, stage)?.[0] || '';
  return {id: item.id, stage, step, left: facts.left, total: formCounts(facts.form).total, closed: facts.closed || facts.gone,
    jobAsks: atApplying && !pressedUnsure(item.background) && !workOf(job, item)?.follows, sending: sending(item.id), stuck: item.stuck, cancelling: item.cancelling, background: item.background,
    live: isLive(item), workStage: atWork?.stage || '', jobsStep: atWork?.follows ? atWork.step?.[0] || '' : '', applyingStep: step, jobStatus: job?.status || '', jobStage: job?.stage || '', starting: applyStarting(item.url)};
}
/** The jobs by address, read once a pass: one search of a list of thousands per row would be felt. */
const jobsByAddress = () => new Map((shared.allJobs || []).map(job => [pageKey(job.url), job]));
/** The Needs you tab's number and the rows drawn under it, from the one draw of the window: an integer each, or null when either is not there to read. */
function needsCounter() {
  const pill = document.getElementById('pl-needs-count'), box = document.getElementById('ap-needs-sections');
  if (!pill || !box) return {tabNumber: null, tabRows: null};
  const text = pill.hidden ? '0' : pill.textContent.trim();
  return {tabNumber: /^\d+$/.test(text) ? Number(text) : null, tabRows: box.querySelectorAll('.ss-row[data-key]').length};
}
// The jobs whose application the person cancelled, by address: what their job said then (its check, as text) and since when. A job back among the checked jobs of Needs you with that check unchanged and no application since came back by itself (A66).
const cancelled = new Map();
function cancelledRows(sessions, jobs, now) {
  const present = new Set(sessions.map(item => pageKey(item.url)));
  for (const item of sessions) if (item.cancelling && !cancelled.has(pageKey(item.url))) cancelled.set(pageKey(item.url), {check: JSON.stringify(jobs.get(pageKey(item.url))?.check ?? null), at: now});
  const listed = new Set((shared.needRows || []).map(row => pageKey(row.key)));
  for (const [key, gone] of cancelled) {
    const job = jobs.get(key);
    const again = present.has(key) && !sessions.some(item => pageKey(item.url) === key && item.cancelling);   // a new application: its own rows say it
    if (again || (job && JSON.stringify(job.check ?? null) !== gone.check)) cancelled.delete(key);   // or checked again: a new press
  }
  return [...cancelled.keys()].filter(key => listed.has(key) && !present.has(key)).map(key => ({id: `cancelled:${key}`, returned: true}));
}
// Section 4 of the plan: what may repair itself does, once, and says so. A tab that counts other than its rows is drawn again from the same list; the report then says `repaired` if the number and the rows agree, else what was wrong.
let repairing = false;
function repair(problem) {
  if (problem.check !== 'counter-rows' || repairing) return problem;
  repairing = true;
  try {
    document.dispatchEvent(new Event('applying-stage'));
    const {tabNumber, tabRows} = needsCounter();
    return tabNumber === tabRows ? {...problem, code: 'repaired'} : problem;
  } catch (error) { console.warn(`state-watch: ${error.message}`); return problem; } finally { repairing = false; }   // repairing never breaks a screen
}
const ask = createProblemAsk({store: localStorage, report: id => reportApplication(id),
  say: ({words, report, notNow}) => {
    const toast = toastMessage({title: t('pagesReport.askTitle'), body: `${t(`pagesReport.${words}`)} ${t('pagesReport.askTail')}`, action: {label: t('pagesReport.updateButton'), run: report}, tone: 'warn'});
    toast.querySelector('.toast-close')?.addEventListener('click', notNow);
  }});
const checks = createStateChecks();
let timer = null;
/** One pass over every row, then the next one by itself. */
function look() {
  clearTimeout(timer);
  timer = setTimeout(look, IDLE_MS);
  if (sessionsFromCache) return;   // the last run's list, until the app answers
  try {
    const jobs = jobsByAddress(), now = performance.now();
    const rows = [...sessionList.map(item => rowOf(item, jobs)), {id: 'tab:needs', ...needsCounter()}, ...cancelledRows(sessionList, jobs, now)];
    const {found, waiting} = checks.read(rows, now);
    for (const problem of found) window.pilot.telemetryRecord('problem', {signal: 'state', ...repair(problem)}).catch(() => {});
    for (const problem of found) ask(problem);   // at most one toast a day: "That did not look right" with Report this (pages/problem-ask.js)
    const looks = checks.takeLooks();   // what each check judged and found nothing wrong on: counted on the computer, sent as numbers on the daily health line
    if (Object.keys(looks).length) window.pilot.telemetryRecord('looks', looks).catch(() => {});
    if (waiting) { clearTimeout(timer); timer = setTimeout(look, AGAIN_MS); }
  } catch (error) { console.warn(`state-watch: ${error.message}`); }   // watching never breaks a screen
}
/** A press on a row's question that the app itself refused (A61: "is not in your questions … Press Apply"): the row offered what the form's own list does not hold, the second witness of a state the row cannot prove alone. Told once a day. */
function refused() {
  window.pilot.telemetryRecord('problem', {signal: 'state', check: 'answer-not-asked', code: 'refused-press'}).catch(() => {});
}
/** Starts watching; called once by app.js. A page that refuses an answer says `answer-refused` on the document. */
export function init() {
  for (const name of ['sessions-loaded', 'applying-stage']) document.addEventListener(name, look);
  document.addEventListener('answer-refused', refused);
}
