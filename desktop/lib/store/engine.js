// One store method through the engine: `python -m src.stores call <entity> <method> '<json>'` (src/stores/__main__.py), so the store on
// this Mac is reached through the engine's own adapter and its schema is never copied here. Its stdout is {"result": …} or {"error": …};
// a line on stderr may say the engine follows the app's folder. The arguments and the answer are the person's data: they never reach
// engine.log, app.log or a report (logArgs + privateOutput); app.log gets one [store] line with the call's identity only.
// Guarded by test/unit/main/store-runs.test.js and test/unit/main/store-call-private.test.js.
import {log} from '../log.js';
import * as pipelineRun from '../pipeline-run.js';
import {awakeSinceWake, WAKE_SETTLE_MS} from '../awake.js';

// A read sends nothing twice when asked again (a write may have been done). Why (D21, 20 Dec 2026): a Notion read that the Mac's sleep broke failed the background poll; asked once more after waking, it answers.
const READS = new Set(['get', 'list', 'section', 'read', 'files']);
const RETRY_WAIT_MS = 10_000;   // the least wait before the one more ask; it waits longer while the computer is still waking (WAKE_SETTLE_MS), so the network is back (review on #5019)

/**
 * Runs `entity.method(kwargs)` in the engine's store and returns its answer's `result`. Throws when the engine gives no answer or the store refuses (with the store's own reason).
 * A read that crossed the computer's sleep (the run's `slept`, lib/pipeline-run.js) and failed is asked once more once the wake has settled (at least RETRY_WAIT_MS); a write never is. `run`, `wait`: injectable for tests.
 */
export async function call(storage, entity, method, kwargs = {}, {run = pipelineRun.run, wait = ms => new Promise(done => setTimeout(done, ms)), again = true} = {}) {
  const started = Date.now();
  const {code, stdout, slept} = await run(storage, ['src.stores', 'call', entity, method, JSON.stringify(kwargs)], undefined, {},
    {logArgs: ['src.stores', 'call', entity, method], privateOutput: true});
  const out = String(stdout || '');
  log('store', `${entity}.${method}`, {exit: code, bytes: Buffer.byteLength(out), ms: Date.now() - started});
  const last = out.trim().split('\n').pop();
  let answer;
  try { answer = JSON.parse(last); } catch { answer = null; }
  if ((code !== 0 || !answer || 'error' in answer) && slept && again && READS.has(method)) {
    log('store', `${entity}.${method} broke while the computer slept: asked once more`, {exit: code});
    await wait(Math.max(RETRY_WAIT_MS, WAKE_SETTLE_MS - awakeSinceWake()));
    return call(storage, entity, method, kwargs, {run, wait, again: false});
  }
  if (!answer) throw new Error(`The store did not answer ${entity}.${method} (exit ${code})`);
  if (code !== 0 || 'error' in answer) throw new Error(`The store refused ${entity}.${method}: ${answer.error || `exit ${code}`}`);
  return answer.result;
}
