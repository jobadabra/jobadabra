/* global window */
// Shared by the apply suite's hold-a-job steps (restart, Stop): start one fixture job and wait on the app's state with the step's hang cap as the only clock.
// Job: wait on state
import {backgroundOf, describeHidden, evaluateOn, hiddenTargets, withFormJudge} from './background-proof.mjs';
import {appLogLines} from './app-log.mjs';
import {ownedWorkerOf} from './own-worker.mjs';
import {pollUntil, stepTimeLeft} from './wait-on-state.mjs';

const applyLines = profile => { try { return appLogLines(profile).filter(line => /\[apply\]/.test(line)).slice(-4).map(line => line.slice(0, 220)).join(' // '); } catch { return '(app log unreadable)'; } };

/** What a step that did not get its state reports: what it waited for and last read, the app's apply lines and the hidden browser's tabs. `seen` is read when it is needed. */
const describe = async (ctx, seen) => `${seen.what} (last read: ${JSON.stringify(seen.state)}) | ${applyLines(ctx.profile)} | ${await describeHidden(ctx.profile)}`;
/** The step's evidence for the runner's hang report (hangError); the runner says it was cut off (lib/runner.mjs withLimit). */
export const hangOf = (ctx, seen) => () => describe(ctx, seen);

/** Waits until `read()` gives a value `accepts` takes, for as long as the step's hang cap leaves (lib/wait-on-state.mjs stepTimeLeft: no clock of its own); -> that value, or throws what `seen` says. */
export const waitOn = async (ctx, seen, read, accepts) => {
  const {value} = await pollUntil(read, accepts, {capMs: stepTimeLeft(), log: () => {}});
  if (!accepts(value)) throw new Error(await describe(ctx, seen));
  return value;
};

/** Saves `mode` (fill, or auto with its confirmation and `waitMin`) and starts the one seeded fixture job; `canned` is the AI stand-in (default: the form judge on top of the current one). Throws the app's refusal. */
export async function startJob(ctx, {form, seed, mode, waitMin, canned = withFormJudge(ctx.proxy.canned(), 'Submit Application')}) {
  if (mode === 'auto' && (!Number.isFinite(waitMin) || waitMin < 0)) throw new Error('Auto startJob requires an explicit nonnegative waitMin');
  const {page, proxy} = ctx;
  proxy.setCanned(canned);
  await seed(form);
  const chosenAt = new Date().toISOString();
  await page.evaluate(apply => window.pilot.saveSettings({apply}), mode === 'auto' ? {mode, chosenAt, autoConfirmedAt: chosenAt, auto: {waitMin}} : {mode, chosenAt});
  const started = await page.evaluate(() => window.pilot.apply({n: 1, mode: 'settings'}));
  if (started?.ok === false) throw new Error(`the app refused to start ${mode}: ${started.error}`);
}

/** The main-process clock bridge: Node's inspector cannot use dynamic import, so require the app's already loaded synchronous ESM module. */
// Why (Codex on #4956): the module is the running app's own copy (Electron's app path: app.asar in a packaged app, desktop/ in dev), never the harness checkout's, which a
// packaged app never loads; `module` is only the fallback when no app path is known.
export function moveAppWaitClock(electron, {module, dueAt}) {
  const {join} = process.getBuiltinModule('path'), {pathToFileURL, fileURLToPath} = process.getBuiltinModule('url');
  const own = electron?.app?.getAppPath?.() ? pathToFileURL(join(electron.app.getAppPath(), 'lib', 'background-apply-clock.js')).href : module;
  const require = process.getBuiltinModule('module').createRequire(own);
  const clock = require(fileURLToPath(own));
  return clock.moveBackgroundWaitClock(Math.max(clock.backgroundWaitNow(), dueAt) + 1);
}

/** Ask the owned service worker to complete a fresh poll; a missing worker or missing acknowledgement is failed evidence. */
export async function pollOwnedBackground(profile, {targets = hiddenTargets, evaluate = evaluateOn} = {}) {
  const all = await targets(profile), worker = ownedWorkerOf(all);   // by its URL, never the first one listed (lib/own-worker.mjs)
  const acknowledged = await evaluate(worker.webSocketDebuggerUrl, 'globalThis.__jobPilottoBackgroundSessions?.poll()', {strict: true});
  if (acknowledged !== true) {
    // Why (1 Nov 2026, apply-3of3 41264415439 + 41264558340, no cause provable): the reply was empty with no error and no /extension/background-apply request reached the app, so the message
    // says what was asked: the reply, every service worker target and whether each one has the poll's global, instead of a guess at a cold or a stale worker.
    const workers = all.filter(target => target.type === 'service_worker');
    // Non-strict on purpose: a strict evaluate has no timer, so a dead worker would hang the step; the diagnostic read answers null on a failure, a close or its 4 s cap.
    const has = await Promise.all(workers.map(async target => {
      const seen = await evaluate(target.webSocketDebuggerUrl, "typeof globalThis.__jobPilottoBackgroundSessions?.poll === 'function'");
      return `${String(target.url).slice(0, 70)} has the poll: ${seen ?? 'unreadable (no reply, closed or 4 s cap)'}`;
    }));
    throw new Error(`the owned extension poll did not acknowledge completion (reply: ${JSON.stringify(acknowledged ?? null)}; asked ${String(worker.url).slice(0, 70)}; service workers: ${has.join(' | ')})`);
  }
  return true;
}

const RESTARTS = 2;   // how often a job that was answered may restart its wait
/**
 * Move the isolated app past this job's due time, then ask the extension's ordinary alarm poll to read it; wait for the app's fresh decision, never an alarm period.
 * A form judged ready again restarts its wait (background-apply-store.js ready), so a due time read just before that judgment is old: the clock then moves past the new one, RESTARTS times at
 * most; a wait that keeps restarting is the app's fault and fails. Why (19 Dec 2026, measured in the journey): the last judgment after an answer came 0.4 s after the clock had moved, and the step waited for
 * the old time until it was cut off. `allowed`: the restarts this job may have, 0 for one that got no answer (#4976 ended a restart without one); one more fails at once and says so.
 */
export async function advancePastDue(ctx, form, seen, {state, reason, allowed = RESTARTS}) {
  const held = await backgroundOf(ctx.page, form.url);
  if (!held?.dueAt) throw new Error('the held job has no due time to advance past');
  const move = dueAt => ctx.app.evaluate(moveAppWaitClock, {module: new URL('../../lib/background-apply-clock.js', import.meta.url).href, dueAt});
  let dueAt = held.dueAt, at = await move(dueAt), restarts = 0;
  seen.what = `the app never decided ${state}/${reason} after the moved due time`;
  return waitOn(ctx, seen, async () => {
    // The alarm normally invokes this same poll. Trigger it directly in the owned worker so Chrome's 30-second heartbeat is not a second test clock.
    await pollOwnedBackground(ctx.profile);
    const record = (seen.state = await backgroundOf(ctx.page, form.url));
    if (record?.state === 'waiting_to_submit' && record.dueAt > dueAt) {
      if (restarts >= allowed) throw new Error(`the wait before Submit restarted ${restarts + 1} time(s); this job may restart it ${allowed}`);
      ({dueAt} = record);
      at = await move(dueAt);
      seen.what = `the app never decided ${state}/${reason} after the moved due time (its wait restarted ${seen.restarts = ++restarts} time(s))`;
    }
    return record;
  }, record => record?.waitDecision?.via === 'extension' && record.waitDecision.at >= at && record.waitDecision.state === state && record.waitDecision.reason === reason);
}
