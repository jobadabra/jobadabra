// Flow health of Find jobs ("search"): one start and one end per search, read from the finished run's own record (lib/pipeline-queue.js tracked, lib/pipeline-tasks.js searchSummary).
// Why (12 Dec 2026, owner: "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting it to us?"): a search that ends well but finds nothing,
// or scores nothing, looked the same as a good one. Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md (8/8).
// What counts: a search that used its 3 minutes is finished, not failed (lib/search-steps.js: "a time-up is not a failure"); Stop is cancelled; no connection is the person's network, a hand-off.
// Invariants: only counts and our own lines are read, only a code leaves (lib/flow-health.js); it never changes or breaks the search.
// Guard: test/unit/main/search-flow.test.js.
import {startAttempt} from './flow-health.js';
import {runFailure} from './run-failure.js';

const ROUTES = ['first', 'you', 'schedule', 'telegram'];
const ENOUGH_NEW = 5;   // fewer new jobs can all be outside the person's search, and then none is scored
const WATCHDOG = /^⚠️ Stopped by Jobadabra: /;   // lib/pipeline-run.js stoppedReason, its fixed start

/** A finished search's run record -> {outcome, step, reason}. `ai`: an AI is set up, so new jobs should have been scored. */
export function searchEnding(record, {ai = true} = {}) {
  const log = record?.log || [];
  if (!record || record.stopped) return {outcome: 'cancelled', step: '', reason: ''};
  if (!record.ok) {
    if (log.some(line => WATCHDOG.test(line))) return {outcome: 'failed', step: '', reason: 'went-quiet'};
    if (record.problem) return {outcome: 'failed', step: 'score', reason: 'not-delivered'};   // the jobs are there, the digest could not be sent
    return runFailure({code: 1, tail: log}) ? {outcome: 'failed', step: '', reason: 'failed'} : {outcome: 'handoff', step: '', reason: 'offline'};
  }
  if (record.found === 0) return {outcome: 'failed', step: '', reason: 'no-jobs'};
  if (ai && record.new >= ENOUGH_NEW && !(record.scored > 0)) return {outcome: 'failed', step: 'score', reason: 'nothing-scored'};
  return {outcome: 'ok', step: 'score', reason: ''};
}

/**
 * PostHog's `search_done` of one finished engine run ({code, seconds, timedOut (the watchdog), endedByTime}, lib/pipeline-run.js onRunEnd).
 * Why (12 Dec 2026): a search that used its 3 minutes is stopped by the app, so its exit code is not 0; most searches do, and they counted as "not ok" and as no first search.
 */
export const searchDoneFacts = ({code, seconds, timedOut, endedByTime}, mode) => ({ok: code === 0 || (!!endedByTime && !timedOut), seconds: Math.round(seconds / 10) * 10, mode, timed_out: !!timedOut});

/** One search's report: `begin()` when it really starts (not while it waits its turn), `end(record)` with the finished run. A press that joined a running search begins nothing, so it ends nothing. */
export function searchFlow(trigger, {ai = () => true} = {}) {
  let attempt = null;
  return {
    begin() { attempt = startAttempt('search', ROUTES.includes(trigger) ? trigger : 'other'); attempt.step('search'); },
    end(record) {
      if (!attempt) return;
      try {
        const {outcome, step, reason} = searchEnding(record, {ai: ai()});
        if (step) attempt.step(step);
        attempt.end(outcome, reason);
      } catch { /* a report never breaks a search */ }
      attempt = null;
    },
  };
}
