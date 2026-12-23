// The record of an Apply batch the person started, once it ended: each job with what became of it, kept in this Mac's run history (runs.json), so Recent activity and Run history show it like any task.
// Why (owner, 23 Dec 2026, the Recent activity redesign): how a batch ended lived in the window only, as a few numbers, and a restart forgot it.
// Invariants: it only writes down the answer Apply gave, and never changes, delays or fails it; a batch held for the person's check is recorded when they answer; one refused before any job is not a run.
// Guard: test/unit/main/apply-batch-record.test.js.
import {log as appLog} from './log.js';
import * as pipeline from './pipeline.js';

const text = value => String(value || '').slice(0, 300);
const jobOf = ({status, title, company, url, reason}) => ({status, title: text(title), company: text(company), url: String(url || ''), ...(reason ? {reason: text(reason)} : {})});
// Chrome's answer names its tabs "Title · Company" and has no outcomes when nothing was drafted (lib/apply.js openBatchInChrome).
function tabOf(tab) {
  if (tab && typeof tab === 'object') return jobOf({...tab, status: 'started'});
  const [title, ...company] = String(tab).split(' · ');
  return {status: 'started', title: text(title), company: text(company.join(' · ')), url: ''};
}

/** Apply's answer as a run record, or null when there is nothing to keep. `state`: the batch's own state when it was stopped (lib/apply-batch-state.js current). Pure. */
export function batchRun(result, {asked = 0, state = null, startedAt, endedAt}) {
  if (!result || result.check || result.cancelled) return null;
  const jobs = result.outcomes?.length ? result.outcomes.map(jobOf) : result.ok && Array.isArray(result.jobs) ? result.jobs.map(tabOf) : [];
  const stopped = state?.state === 'stopped' ? state : null;
  if (!jobs.length && !stopped) return null;
  const left = {...(result.waitingForYou ? {waitingForYou: result.waitingForYou} : {}), ...(result.alreadyApplying ? {alreadyApplying: result.alreadyApplying} : {})};
  return {id: endedAt, kind: 'applyBatch', trigger: 'you', where: 'mac', startedAt: new Date(startedAt).toISOString(), endedAt: new Date(endedAt).toISOString(), ok: true,
    ...(stopped?.byYou ? {stopped: 'you'} : {}), batch: {asked: asked || jobs.length, jobs, ...left, ...(stopped && !stopped.byYou ? {halted: text(stopped.error)} : {})}};
}

/** Runs `work` (the batch) and keeps how it ended. `on` false: a scheduled run or one refused for the browser, which are not the person's batch. -> work's own answer, always. */
export async function recordBatch(storage, {on = true, asked = 0, state = () => null, clock = Date.now, save = run => pipeline.saveRuns(storage, [run, ...pipeline.runs(storage)]), log = appLog}, work) {
  const startedAt = clock(), result = await work();
  if (!on) return result;
  try {
    const run = batchRun(result, {asked, state: state(), startedAt, endedAt: clock()});
    if (run) { save(run); log('apply', 'batch kept in run history', {jobs: run.batch.jobs.length, started: run.batch.jobs.filter(job => job.status === 'started').length}); }
  } catch (error) { log('apply', 'batch not kept in run history', {error: text(error?.message || error)}); }
  return result;
}
