// Owns: the scheduled search's extra two minutes (src/sources/read_ahead.py): after a search the app started by itself, the employer sites its 3 minutes did not
// reach are downloaded for the next one. No AI, no row, no message; a search of any kind stops it, so a person's press never shares the network with it.
// Why (owner, 14 Dec 2026, asked via AskUserQuestion: "Yes, scheduled +2 min"): the owner's scheduled searches read 39 of 2,280 sites. A pressed Find jobs stays at 3 minutes.
// Guarded by: test/unit/main/read-ahead.test.js.
import {log as appLog} from './log.js';

export const READ_AHEAD_S = 120;
const GRACE_MS = 5000;   // the engine ends by itself at its budget; past this it is stopped
let child = null;

// `exec` and `stop` are pipeline-run.js's run and stopChild, handed in by pipeline-tasks.js: importing them here closes an import cycle.
/** Starts it after a search: only a scheduled one that was not stopped. Resolves when it ends (never throws); null when it does not start. */
export function readAhead(storage, {trigger, code}, exec) {
  if (trigger !== 'schedule' || code === null || child) return null;
  return exec(storage, ['src.sources.read_ahead', '--budget', String(READ_AHEAD_S)], () => {}, {},
    {stopAfterMs: READ_AHEAD_S * 1000 + GRACE_MS, onChild: started => { child = started; started.once('exit', () => { child = null; }); }})
    .catch(error => { child = null; appLog('run', 'read ahead did not start', {error: error.message}); });
}

/** Ends it now: another search starts. What it read is kept. */
export function stopReadAhead(stop) {
  if (child) stop(child);
}
