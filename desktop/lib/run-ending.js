// How a run ended, for its row in the run history, when the engine could not save that itself (the app killed it): the status and the words, and a close that is tried again when it fails.
// Why (A281, 23 Dec 2026, 0.9.107): the app ended a search at its 3 minutes just after the computer woke, the row's close failed without a word, and the next start wrote "nothing was heard
// from it" over a run this Mac had seen end. Guard: test/unit/main/run-one-ending.test.js.
import {log as appLog} from './log.js';

const TIME_UP = "Ended at the search's 3 minutes: what it had not reached waits for the next search.";   // src/notion/cron_runs.py TIME_UP_WORDS: the engine's own words for the same end
/** What closeQuiet() writes on a row nobody saw end; `seenEnd` rows never keep it on screen (lib/run-history.js merge). */
export const LOST_WORDS = 'Stopped without finishing: nothing was heard from it after';
/** When a failed close is tried again, after the failure (ms); the next start of the app is the last try (closeQuiet). A test sets its own. */
export const CLOSE = {againMs: [30000, 120000, 600000]};

/** A run's end as its row keeps it: {status, reason}. `run`: this Mac's record or the same facts ({ok, endedByTime, summary, problem}); `fallback`: the words when it has none. */
export function endingOf(run, fallback = 'Stopped before it finished. What it saved is kept; the next run continues.') {
  if (run.endedByTime) return {status: 'Warnings', reason: TIME_UP};   // Partial, never Failed
  return run.ok ? {status: 'Warnings', reason: 'It finished, but its report was not saved.'} : {status: 'Failed', reason: run.summary || run.problem || fallback};
}

/** Closes a killed run's row: `close()` resolves to whether it changed the row. A failure is logged with its cause and tried again after each CLOSE.againMs. Resolves after the first try, so the run's own end never waits. */
export async function closeOrRetry(close, runId, tries = CLOSE.againMs) {
  try {
    const closed = await close();
    appLog('run', `its run row ${closed ? 'was closed by the app' : 'needed no close'}`, {run_id: runId});
  } catch (error) {
    const [wait, ...rest] = tries;
    appLog('run', `its run row was not closed: ${wait ? `tried again in ${Math.round(wait / 1000)} s` : 'the next start closes it'}`, {run_id: runId, error: String(error?.message || error).slice(0, 200)});
    if (wait) setTimeout(() => closeOrRetry(close, runId, rest), wait).unref?.();
  }
}
