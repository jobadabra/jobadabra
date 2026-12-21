// A job whose saved background run is there but cannot be read, and a job that stood in the queue while the browser answered: their codes, their words, and the one report of each.
// Why (21 Dec 2026, seen live): a saved run came back damaged from the store. It was read as "nothing there", so two reopened applications were refused at every poll, stood on "Filling" and nobody was told.
// Invariants: an unreadable run is never "no run": nothing is started, sent or refilled on it; only the person's Cancel ends it. The report holds a fixed code only, never the text, an address or a job.
// Guard: test/guards/safety/unreadable-run.test.js.
import {startAttempt} from './flow-health.js';
import {log as appLog} from './log.js';

/** The store error's code, and the card's hand-over reason. */
export const UNREADABLE = 'RUN_UNREADABLE', UNREAD = 'run_unreadable';
/** The hand-over reason of a job still queued although the browser answers (lib/browser-unanswered.js createHeldWatch). */
export const NOT_STARTED = 'not_started';
export const UNREADABLE_WORDS = 'This job\'s saved application can\'t be read. Cancel it in Applying first.';
/** Whether a store call failed because the job's saved run cannot be read. */
export const isUnreadable = error => error?.code === UNREADABLE;

/** One application that never got its form, as a failed background attempt at the queue. `reason`: a hand-over code of this file. */
export function reportStanding(reason, start = startAttempt) {
  try { const attempt = start('background', 'fill'); attempt.step('queue'); attempt.end('failed', reason.replace(/_/g, '-')); } catch { /* a report never breaks applying */ }
}

const told = new Set();   // Application ids: said once per job and app run, as every poll reads it again
/** The error for the saved run of Application `id` that cannot be read (`size`: its length, for the log); the first one of a job is logged and reported. */
export function unreadableRun(id, size, {log = appLog, report = reportStanding} = {}) {
  if (!told.has(id)) {
    told.add(id);
    log('apply', 'a saved background application could not be read', {app: id, size});
    report(UNREAD);
  }
  return Object.assign(new Error(UNREADABLE_WORDS), {code: UNREADABLE});
}
