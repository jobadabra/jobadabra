// Hands the rows of Applying, as the window reads them, to the checks of states that cannot be (state-checks.js) and what they find to the app's one reporter (lib/problem-report.js), at every refresh of the list and every 15 s.
// It draws nothing and changes nothing. Only the check, its code, the seconds and the session's own id cross to the app; the id stays on this computer. Guard: desktop/integration/app/state-watch.test.js.
import {pipelineStage} from '../pipeline-stage.js';
import {pressedUnsure} from '../ready-groups.js';
import {sending} from '../ready-sending.js';
import {formCounts} from '../session-summary.js';
import {AGAIN_MS, IDLE_MS, createStateChecks} from '../state-checks.js';
import {factsOf, stepAt, workOf} from './session-step.js';
import {pageKey} from './jobs.js';
import {formGone, formReady, formShown, pausedTab, sessionList, sessionsFromCache} from './sessions.js';
import {shared} from './shared.js';

/** One session as its rows show it: its Applying row's stage and step, and whether its Jobs row asks "Was it sent?" (pages/jobs-render.js asks a job at Applying whose own application does not lead its row). */
function rowOf(item, atApplying) {
  const facts = factsOf(item), stage = pipelineStage(item, formGone, formReady(item), pausedTab(item), formShown(item)), job = atApplying.get(pageKey(item.url));
  return {id: item.id, stage, step: stepAt(item, stage)?.[0] || '', left: facts.left, total: formCounts(facts.form).total, closed: facts.closed || facts.gone,
    jobAsks: !!job && !pressedUnsure(item.background) && !workOf(job, item)?.follows, sending: sending(item.id), stuck: item.stuck, cancelling: item.cancelling, background: item.background};
}
/** The jobs at Applying by address, read once a pass: only they can ask, and one search of a list of thousands per row would be felt. */
const applyingJobs = () => new Map((shared.allJobs || []).filter(job => job.stage === 'Applying').map(job => [pageKey(job.url), job]));
const checks = createStateChecks();
let timer = null;
/** One pass over every row, then the next one by itself. */
function look() {
  clearTimeout(timer);
  timer = setTimeout(look, IDLE_MS);
  if (sessionsFromCache) return;   // the last run's list, until the app answers
  try {
    const atApplying = applyingJobs();
    const {found, waiting} = checks.read(sessionList.map(item => rowOf(item, atApplying)), performance.now());
    for (const problem of found) window.pilot.telemetryRecord('problem', {signal: 'state', ...problem}).catch(() => {});
    if (waiting) { clearTimeout(timer); timer = setTimeout(look, AGAIN_MS); }
  } catch (error) { console.warn(`state-watch: ${error.message}`); }   // watching never breaks a screen
}
/** Starts watching; called once by app.js. */
export function init() {
  for (const name of ['sessions-loaded', 'applying-stage']) document.addEventListener(name, look);
}
