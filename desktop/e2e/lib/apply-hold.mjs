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

/** Move the running app's own wait clock past `dueAt`, in the main process; a missing clock, or a clock that did not move, fails here instead of waiting the real time. */
// Why (#4956's first CI run, 50436226684): requiring the module by path loaded a second copy in the packaged app, so the move reached a clock the app never read and the step
// waited the real 5 minutes. The app's own instance is the one its module puts on the main process's global (e2e only); `module` is read only to say whether a copy by path differs.
export async function moveAppWaitClock(electron, {module, dueAt}) {
  const own = globalThis.__jobadabraBackgroundWaitClock;
  if (!own) throw new Error("the app's wait clock is not on its main process's global: is this app launched with JOBADABRA_E2E=1, and does it hold lib/background-apply-clock.js?");
  const at = await own.move(Math.max(own.now(), dueAt) + 1);
  if (!(own.now() > dueAt)) throw new Error(`the app's wait clock did not move past ${dueAt}: it reads ${own.now()}`);
  let byPath;
  try {
    const {join} = process.getBuiltinModule('path'), {pathToFileURL, fileURLToPath} = process.getBuiltinModule('url');
    const file = electron?.app?.getAppPath?.() ? pathToFileURL(join(electron.app.getAppPath(), 'lib', 'background-apply-clock.js')).href : module;
    const copy = process.getBuiltinModule('module').createRequire(file)(fileURLToPath(file));
    byPath = copy.backgroundWaitNow === own.now ? 'the same instance' : 'a second copy';
  } catch (error) { byPath = `unreadable (${error.message})`; }   // evidence only: the move above already succeeded
  return {at, byPath};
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

/** Move the isolated app past this job's due time, then ask the extension's ordinary alarm poll to read it; wait for the app's fresh decision, never an alarm period. */
export async function advancePastDue(ctx, form, seen, {state, reason}) {
  const held = await backgroundOf(ctx.page, form.url);
  if (!held?.dueAt) throw new Error('the held job has no due time to advance past');
  const {at, byPath} = await ctx.app.evaluate(moveAppWaitClock, {module: new URL('../../lib/background-apply-clock.js', import.meta.url).href, dueAt: held.dueAt});
  console.log(`  (clock) moved the app's own wait clock past the due time; the module loaded by path is ${byPath}`);
  seen.what = `the app never decided ${state}/${reason} after the moved due time`;
  return waitOn(ctx, seen, async () => {
    // The alarm normally invokes this same poll. Trigger it directly in the owned worker so Chrome's 30-second heartbeat is not a second test clock.
    await pollOwnedBackground(ctx.profile);
    return (seen.state = await backgroundOf(ctx.page, form.url));
  }, record => record?.waitDecision?.via === 'extension' && record.waitDecision.at >= at && record.waitDecision.state === state && record.waitDecision.reason === reason);
}
