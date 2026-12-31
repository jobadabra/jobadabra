// What a finished engine run reports as failed (a pure move out of telemetry-handlers.js so the ask gate can use the same verdict without that file's imports).
import {CRASH_LINE} from './crash-line.js';
/** The engine's exit code for one job it stopped on purpose, its reason the last ⚠️ line (src/ai/kit.py JOB_STOPPED): not a failed run. */
export const JOB_STOPPED = 3;
// Why (7 Nov 2026, Sentry 4Z, 4Y; 31 Dec 2026): a job that died on a failed name lookup or an unreachable network was reported as a failed run for every user who went offline. The error line is the engine's own exception text; the system's words (Linux, macOS, getaddrinfo) count only after their [Errno n], and an AI program, which gives no [Errno n], only in its own "API Error: Can't reach the API server … (CODE)" line (31 Dec 2026: a kit cut off by a sleep was told as broken). So a job title or message that merely contains such words is still a failure.
const OFFLINE = /\[(?:Errno|WinError) (?:10050|10051|10065|11001|11002|11003|11004)\]|\[Errno -?\d+\] (?:getaddrinfo failed|Name or service not known|Temporary failure in name resolution|nodename nor servname provided|Network is unreachable|Network is down|No route to host)|API Error: Can't reach the API server\b.*\((?:ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH)\)/i;   // the errno words and codes mirror src/offline.py CODES: change both together. The last is the AI program's own words (31 Dec 2026)
const ZERO_COUNT = /\b0 (?:failed|skipped)\b/gi;   // "0 failed" is a count, not an error line (src/warning_lines.py ZERO, the same rule)
// What a run that did not end with 0 reports as failed, or null for a run the person or the app ended on purpose.
// Design (se, 4 Nov 2026; the 20 Oct fix came back as Sentry APP-4X, 3D and 7 Windows ones): a run ends in one of four ways, and only two of them are failures.
//   finished by itself      -> exit 0: no report here; non-zero: run_failed, with its error line
//   ended by the watchdog   -> run_failed ("stopped by the app: no output for N min"): a hang is a real problem
//   ended by the app on purpose (Stop, quit, restart, the press's 3 minutes) -> never a failure, whatever exit code the OS gave it
//   ended from outside the app (no exit code)                  -> never a failure
// The OS code of a stop is not a verdict (Windows taskkill /F gives 1, the engine's own SIGTERM handler 143), so the caller says who ended the run (`stopped`, lib/pipeline-run.js).
// 20 Oct 2026: such runs were reported as failed with their last ordinary line as the "error" ("Enriched 100 of 100 job(s); 0 failed", "Shared 0 employer feeds…").
// Why (7 Nov 2026, Sentry 4H 4W 4R 4T 4J 4Q): an unexplained exit is labelled by its code, never by the last ORDINARY line (that put six titles on one unexplained exit). The tail stays in the event as data.
// It is the label, not the cause: the exit's cause waits for an event carrying `code` (lib/sentry.js runExtra).
// Guard: test/unit/main/telemetry-run-end.test.js.
// The line that says what went wrong: the exception line that closes the run's last traceback, else its last line with a failure word; '' for none. The run's own
// bookkeeping is never one, though a run's link can hold the word "failed". Why (14 Dec 2026, Sentry 5T, 5V): a warning printed after the crash, or nothing, was the label.
// A class name is enough: "http.client.RemoteDisconnected: Remote end closed connection" holds none of the words, and was told as "exited before reporting a reason" (24 Dec 2026, Sentry APP-74).
const EXCEPTION = /^(?:[a-z_]\w*\.)+[A-Z]\w*(?::|$)/;
const CRASH_START = /^Traceback /, RUN_ROW = /^(?:Cronjob run logged|Job logged): /;
/** tail: the last output lines of an engine run -> the one line that says what failed, as printed (for a log or Sentry, never for the page); '' when no line does. */
export function errorLineOf(tail) {
  const lines = tail.map(String), newest = [...lines].reverse();
  const crash = lines.some(line => CRASH_START.test(line)) && newest.find(line => CRASH_LINE.test(line) && !CRASH_START.test(line));
  return crash || newest.find(line => EXCEPTION.test(line) || !RUN_ROW.test(line) && /error|exception|traceback|failed|refused/i.test(line.replace(ZERO_COUNT, ''))) || '';
}
/**
 * The warnings a finished run is reported with, in order ([]: none): what it wrote itself ({result: {warnings: [{message}]}}) when it ended with 0; for a run the press's time ended (`endedByTime`),
 * `warned`: the warning lines the app read before it stopped it. A run the person stopped, or one that failed (runFailure), gives none.
 * Why (14 Dec 2026, Windows with Antigravity): taskkill ends the engine before it writes its result, and the stop is not exit 0, so four searches that scored nothing told us nothing.
 * Why not the result of a time-up: on a Mac it holds "Ended at the search's 3 minutes", true of most searches and no problem.
 */
export function runWarned({code, endedByTime = false, timedOut = '', warned = [], result = null}) {
  if (endedByTime && !timedOut) return warned;
  return code === 0 ? (result?.warnings || []).map(item => item?.message).filter(Boolean) : [];
}
/** The engine returned exit 1 without any more specific diagnosis. */
export const UNSAID_EXIT = 'Error: the engine exited with status 1 before reporting a reason';

// The failures a sleep makes: the store's server did not answer (src/notion/retry.py NoAnswer), or a connection that broke or timed out. Any other error across a sleep is ours and is reported.
// Why (review on #5019): a real crash in a long run that crossed a sleep must still reach Sentry.
const SLEEPS_BREAK = /\b(?:NoAnswer|[\w.]*(?:Connection\w*Error|Timeout\w*|URLError|RemoteDisconnected))\b/;

/** Whether every one of these error or warning lines is what a sleep breaks: a connection that ended or an answer that never came. False for no line. */
export const sleepBreaks = lines => lines.length > 0 && lines.every(line => SLEEPS_BREAK.test(String(line)));

/** Whether these lines of a run end in "no internet" (OFFLINE). */
export const offlineRun = tail => OFFLINE.test(errorLineOf(tail));

/** The `run_failed` report of a run that did not end with 0, or null when it was not a failure. Takes {code (exit code or null), timedOut (the watchdog's reason or ''), stopped (the app ended it on purpose), tail (its last log lines), errorKind (a private run's error type)}; returns {error, timedOut?, cutOff}. Its data comes from lib/pipeline-run.js's close handler. Never throws. */
export function runFailure({code, timedOut, stopped = false, tail = [], errorKind = '', slept = false}) {
  if (!timedOut && (code === null || stopped || code === JOB_STOPPED)) return null;
  const error = timedOut ? `stopped by the app: ${timedOut}` : errorLineOf(tail) || errorKind || (code === 1 ? UNSAID_EXIT : `exit ${code}, no error line`);   // errorKind: a run whose output is private (a store call) has no tail (Sentry 2C)
  if (!timedOut && OFFLINE.test(error)) return null;   // no connection is the person's network, not a failure of ours (src/offline.py says it in a sentence where it can)
  // A run that crossed the computer's sleep and broke as a sleep breaks things (SLEEPS_BREAK) counts as neither a good run nor a failed one (telemetry-handlers.js countRun); it is kept in our own reports, never sent as an error (lib/nameless.js notForSentry). The watchdog counts only awake time, so its stop always is one.
  return {error, ...(timedOut ? {timedOut} : slept && SLEEPS_BREAK.test(error) ? {aroundSleep: true} : {}), cutOff: /cut off|max_tokens|Unterminated string/i.test(tail.join(' '))};
}
