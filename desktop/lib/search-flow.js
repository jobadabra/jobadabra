// Flow health of Find jobs ("search"): one start and one end per search, read from the finished run's own record (lib/pipeline-queue.js tracked, lib/pipeline-tasks.js searchSummary).
// Why (12 Dec 2026, owner: "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting it to us?"): a search that ends well but finds nothing,
// or scores nothing, looked the same as a good one. Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md (8/8).
// What counts: a search that used its 3 minutes is finished, not failed (lib/search-steps.js: "a time-up is not a failure"); Stop is cancelled; no connection is the person's network, a hand-off.
// A search that scored nothing and left its jobs to the scoring queue (lib/pipeline-tasks.js scoreQueue) is told when that queue ends, by what it scored (Gitar on #4624).
// Invariants: only counts and our own lines are read, only a code leaves (lib/flow-health.js); it never changes or breaks the search.
// Guard: test/unit/main/search-flow.test.js.
import {startAttempt} from './flow-health.js';
import {runFailure} from './run-failure.js';

const ROUTES = ['first', 'you', 'schedule', 'telegram'];
const ENOUGH_NEW = 5;   // fewer new jobs can all be outside the person's search, and then none is scored
const WATCHDOG = /^⚠️ Stopped by Jobadabra: /;   // lib/pipeline-run.js stoppedReason, its fixed start

const SCORED = /^Scored (\d+) of (\d+) job\(s\)$/;   // the queue's last line (src/daily_modes.py score_mode)

/** A finished search's run record -> {outcome, step, reason}. `ai`: an AI is set up, so new jobs should have been scored. */
export function searchEnding(record, {ai = true} = {}) {
  const log = record?.log || [];
  if (!record || record.stopped || record.notRun) return {outcome: 'cancelled', step: '', reason: ''};
  if (!record.ok) {
    if (log.some(line => WATCHDOG.test(line))) return {outcome: 'failed', step: '', reason: 'went-quiet'};
    if (record.problem) return {outcome: 'failed', step: 'score', reason: 'not-delivered'};   // the jobs are there, the digest could not be sent
    return runFailure({code: 1, tail: log}) ? {outcome: 'failed', step: '', reason: 'failed'} : {outcome: 'handoff', step: '', reason: 'offline'};
  }
  if (record.found === 0) return {outcome: 'failed', step: '', reason: 'no-jobs'};
  if (ai && !record.endedByTime && record.new >= ENOUGH_NEW && !(record.scored > 0)) return {outcome: 'failed', step: 'score', reason: 'nothing-scored'};
  return {outcome: 'ok', step: 'score', reason: ''};
}

/** How a search ends whose scores were all left to the queue, by the queue's run record: it scored some, it scored none of enough, or it was stopped (a new search does that) and says nothing. */
export function queueEnding(record) {
  if (!record || record.stopped || !record.ok) return searchEnding(record);
  const said = (record.log || []).map(line => SCORED.exec(line)).filter(Boolean).pop();
  return said && Number(said[2]) >= ENOUGH_NEW && Number(said[1]) === 0 ? {outcome: 'failed', step: 'score', reason: 'nothing-scored'} : {outcome: 'ok', step: 'score', reason: ''};
}

/**
 * PostHog's `search_done` of one finished engine run ({code, seconds, timedOut (the watchdog), endedByTime}, lib/pipeline-run.js onRunEnd).
 * Why (12 Dec 2026): a search that used its 3 minutes is stopped by the app, so its exit code is not 0; most searches do, and they counted as "not ok" and as no first search.
 */
export const searchDoneFacts = ({code, seconds, timedOut, endedByTime}, mode) => ({ok: code === 0 || (!!endedByTime && !timedOut), seconds: Math.round(seconds / 10) * 10, mode, timed_out: !!timedOut});

let lastAttempt = '';
/** The attempt id of the search that finished last in this app, '' when none did or reports are off: a report about it carries it. */
export const lastSearchAttempt = () => lastAttempt;

/** One search's report: `begin()` when it really starts (not while it waits its turn), `end(record, queue)` with the finished run and the promise of the scoring queue it started ({run}), or null. A press that joined a running search begins nothing, so it ends nothing. */
export function searchFlow(trigger, {ai = () => true} = {}) {
  let attempt = null;
  return {
    begin() { lastAttempt = '';   // a report during or after this search must not name the one before it
      attempt = startAttempt('search', ROUTES.includes(trigger) ? trigger : 'other'); attempt.step('search'); },
    async end(record, queue = null) {
      const mine = attempt;
      attempt = null;
      if (!mine) return;
      lastAttempt = mine.about?.().attempt || '';
      try {
        let ending = searchEnding(record, {ai: ai()});
        const unscored = ending.reason === 'nothing-scored' || (ending.outcome === 'ok' && !(record.scored > 0));
        if (queue && unscored) { mine.step('score'); ending = queueEnding((await queue)?.run); }
        if (ending.step) mine.step(ending.step);
        mine.end(ending.outcome, ending.reason);
      } catch { /* a report never breaks a search */ }
    },
  };
}
