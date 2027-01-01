// One store method through the engine: `python -m src.stores call <entity> <method> '<json>'` (src/stores/__main__.py), so the store on
// this Mac is reached through the engine's own adapter and its schema is never copied here. Its stdout is {"result": …} or {"error": …};
// a line on stderr may say the engine follows the app's folder. The arguments and the answer are the person's data: they never reach
// engine.log, app.log or a report (logArgs + privateOutput); app.log gets one [store] line with the call's identity only.
// Guarded by test/unit/main/store-runs.test.js and test/unit/main/store-call-private.test.js.
import {log} from '../log.js';
import * as pipelineRun from '../pipeline-run.js';
import {awakeSinceWake, sleptMs, WAKE_SETTLE_MS} from '../awake.js';
import {killTree} from '../kill-tree.js';
import {storeTook} from '../send-step.js';

// A call asked again after the sleep broke it: Why (D21, 20 Dec 2026): a Notion read that the Mac's sleep broke failed the background poll; asked once more after waking, it answers.
// Writes that set a value (the same call twice leaves the same store) are asked again too: a section is found by its title and replaced. Never `add`, `attach` or `finish`.
// Why (21 Dec 2026, Sentry JOBADABRA-APP-71): applications.set_section broke with TimeoutError across a sleep and its job was skipped.
const AGAIN = new Set(['get', 'list', 'section', 'read', 'files', 'set_section', 'set_status', 'update', 'upsert']);
// A call's total time on the wall clock, for a call that crossed a sleep and is safe to ask again (AGAIN): the run's own watchdog counts only awake time (lib/pipeline-run.js LIMITS), so a call that
// hung through a sleep ran on for 14 minutes after it. A call awake the whole time, or one that must not be sent twice, runs to its own end as before (review on #5029: a slow bulk call is not cut).
// Store calls take about 1 s (the owner's log: 905 calls, median 1.4 s). Why (21 Dec 2026, the owner's 02:32-02:47 set_section).
export const DEADLINE_MS = 180_000;
const CHECK_MS = 5000;
// A read that got no answer (src/notion/retry.py NoAnswer: already asked twice in that run) is asked once more, in a new run, after a short wait. Never a write.
// Why (23 Dec 2026, JOBADABRA-APP-73): one silent matches.get, with other reads working seconds later, left a fill without the job's record. Worst case: 16 s + 3 s + 16 s.
const READS = new Set(['get', 'list', 'section', 'read', 'files']);
export const SILENT_WAIT_MS = 3000;
const RETRY_WAIT_MS = 10_000;   // the least wait before the one more ask; it waits longer while the computer is still waking (WAKE_SETTLE_MS), so the network is back (review on #5019)

/**
 * Runs `entity.method(kwargs)` in the engine's store and returns its answer's `result`. Throws when the engine gives no answer or the store refuses (with the store's own reason).
 * A call that is safe to ask again (AGAIN) and crossed the computer's sleep (the run's `slept`, lib/pipeline-run.js) is stopped past DEADLINE_MS on the wall clock; one that failed or was stopped is asked
 * once more once the wake has settled (at least RETRY_WAIT_MS). A clean answer always wins, even at the deadline. `run`, `wait`, `now`, `every`, `stop`, `slept`: injectable for tests.
 */
export async function call(storage, entity, method, kwargs = {}, options = {}) {
  const {person = false, silent = true, run = pipelineRun.run, wait = ms => new Promise(done => setTimeout(done, ms)), again = true, now = Date.now, every = (fn, ms) => setInterval(fn, ms), stop = child => killTree(child), slept: asleep = sleptMs} = options;
  const started = now(), sleptBefore = asleep();
  let child = null, late = false;
  // Timers stand still while the computer sleeps; the first tick after it (a dark wake or the real one) finds the deadline passed by the wall clock and stops the call.
  const deadline = AGAIN.has(method) && every(() => { if (!late && now() - started > DEADLINE_MS && asleep() > sleptBefore) { late = true; log('store', `${entity}.${method} gave no answer in ${DEADLINE_MS / 1000} s: stopped`); if (child) stop(child); } }, CHECK_MS);
  deadline?.unref?.();
  let done;
  try {
    done = await run(storage, ['src.stores', 'call', entity, method, JSON.stringify(kwargs), ...(person ? ['--person'] : [])], undefined, {},
      {logArgs: ['src.stores', 'call', entity, method], privateOutput: true, asksAgain: silent && READS.has(method) ? ['NoAnswer'] : [], onChild: spawned => { child = spawned; if (late) stop(spawned); }});
  } finally { if (deadline) clearInterval(deadline); }
  const {code, stdout, slept} = done;
  const out = String(stdout || '');
  const took = now() - started;
  storeTook(took);
  log('store', `${entity}.${method}`, {exit: code, bytes: Buffer.byteLength(out), ms: took});
  const last = out.trim().split('\n').pop();
  let answer;
  try { answer = JSON.parse(last); } catch { answer = null; }
  if ((code !== 0 || !answer || 'error' in answer) && (slept || late) && again && AGAIN.has(method)) {
    log('store', `${entity}.${method} ${late ? 'ran past its deadline' : 'broke while the computer slept'}: asked once more`, {exit: code});
    await wait(Math.max(RETRY_WAIT_MS, WAKE_SETTLE_MS - awakeSinceWake()));
    return call(storage, entity, method, kwargs, {...options, again: false});
  }
  if (silent && READS.has(method) && /^NoAnswer\b/.test(answer?.error || '')) {
    log('store', `${entity}.${method} got no answer: asked once more`, {exit: code});
    await wait(SILENT_WAIT_MS);
    return call(storage, entity, method, kwargs, {...options, silent: false});
  }
  if (late && (code !== 0 || !answer || 'error' in answer)) throw new Error(`The store did not answer ${entity}.${method} within ${DEADLINE_MS / 1000} s`);   // a clean answer at the deadline wins (review on #5029)
  if (!answer) throw new Error(`The store did not answer ${entity}.${method} (exit ${code})`);
  if (code !== 0 || 'error' in answer) throw new Error(`The store refused ${entity}.${method}: ${answer.error || `exit ${code}`}`);
  return answer.result;
}
