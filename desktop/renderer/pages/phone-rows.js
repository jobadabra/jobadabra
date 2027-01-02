// Hands Applying, as this window draws it, to the copy for the person's iPhone (lib/phone-handlers.js): the same stages, sections and steps, so the phone never says another thing about an application than this computer.
// Privacy: a row's own line can name a form's question, so only the step's short name goes ("Answer", "Sign in"). It draws nothing. Guard: test/unit/renderer/phone-rows.test.js (applicationRows).
import {buttonOf, sectionOf, workOf} from '../next-step.js';
import {pipelineStage} from '../pipeline-stage.js';
import {applicationRows} from '../phone-view.js';
import {justSent} from './applying-page.js';
import {stepAt} from './session-step.js';
import {formGone, formReady, formShown, pausedTab, sessionList, sessionsFromCache} from './sessions.js';
import {shared} from './shared.js';

const WAIT_MS = 1500;   // one report for a burst of redraws
let told = '', timer = 0;

function tell() {
  timer = 0;
  if (sessionsFromCache || !shared.allJobs) return;   // the list of the last run, or no jobs yet: not what is true now
  const rows = applicationRows({sessions: sessionList, jobs: shared.allJobs, waiting: shared.needRows || [], sent: justSent(shared.allJobs), sectionOf, buttonOf, workOf,
    stageOf: item => pipelineStage(item, formGone, formReady(item), pausedTab(item), formShown(item)), stepAt});
  const now = JSON.stringify(rows);
  if (now !== told) window.pilot.phoneApplying(rows).then(() => { told = now; }, () => {});
}
/** Called once by app.js. */
export function init() { for (const name of ['sessions-loaded', 'applying-stage']) document.addEventListener(name, () => { timer ||= setTimeout(tell, WAIT_MS); }); }
