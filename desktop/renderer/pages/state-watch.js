// Hands the rows of Applying, as the window reads them, to the checks of states that cannot be (state-checks.js) and what they find to the app's one reporter (lib/problem-report.js), at every refresh of the list.
// It draws nothing and changes nothing. Only the check, its code, the seconds and the session's own id cross to the app; the id stays on this computer. Guard: desktop/integration/app/state-watch.test.js.
import {pipelineStage} from '../pipeline-stage.js';
import {pressedUnsure} from '../ready-groups.js';
import {sending} from '../ready-sending.js';
import {formCounts} from '../session-summary.js';
import {AGAIN_MS, createStateChecks} from '../state-checks.js';
import {factsOf, stepAt, workOf} from './session-step.js';
import {formGone, formReady, formShown, pausedTab, sessionJob, sessionList, sessionsFromCache} from './sessions.js';

/** One session as its rows show it: its Applying row's stage and step, and whether its Jobs row asks "Was it sent?" (pages/jobs-render.js asks a job at Applying whose own application does not lead its row). */
function rowOf(item) {
  const facts = factsOf(item), stage = pipelineStage(item, formGone, formReady(item), pausedTab(item), formShown(item)), job = sessionJob(item);
  return {id: item.id, stage, step: stepAt(item, stage)?.[0] || '', left: facts.left, total: formCounts(facts.form).total, closed: facts.closed || facts.gone,
    jobAsks: job.stage === 'Applying' && !pressedUnsure(item.background) && !workOf(job, item)?.follows, sending: sending(item.id), stuck: item.stuck, cancelling: item.cancelling, background: item.background};
}
const checks = createStateChecks();
let timer = null;
function look() {
  clearTimeout(timer);
  timer = null;
  if (sessionsFromCache) return;   // the last run's list, until the app answers
  try {
    const {found, waiting} = checks.read(sessionList.map(rowOf), performance.now());
    for (const problem of found) window.pilot.telemetryRecord('problem', {signal: 'state', ...problem}).catch(() => {});
    if (waiting) timer = setTimeout(look, AGAIN_MS);
  } catch (error) { console.warn(`state-watch: ${error.message}`); }   // watching never breaks a screen
}
/** Starts watching; called once by app.js. */
export function init() {
  for (const name of ['sessions-loaded', 'applying-stage']) document.addEventListener(name, look);
}
