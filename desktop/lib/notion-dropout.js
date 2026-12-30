// Owns: whether a run's "Notion gave no answer" warning is a short dropout (counted in our own reports, no error) or Notion staying unreachable (sent to Sentry).
// Guarded by: test/unit/main/notion-dropout.test.js. The engine's words it reads come from src/notion_outage.py said().
import fs from 'node:fs';
import {logPath} from './request-log.js';

const STATE = 'notion-dropout.json';
// Why (30 Dec 2026, Sentry APP-77, 78, 79): a lost connection or a name that did not resolve lasted seconds to about 5 minutes on the owner's Mac (longest right after a wake).
// An hour is far past that; 3 runs so that two unlucky moments an hour or more apart are not an outage.
export const LASTING_MS = 60 * 60 * 1000, LASTING_RUNS = 3;
const FORGET_MS = 24 * 60 * 60 * 1000;   // failures further apart than this are not one outage
const TAIL_BYTES = 256 * 1024;

// An HTTP answer is never a dropout: the engine then writes "(HTTP 503)" or the error class HTTPError, and neither matches.
const NO_ANSWER = [
  /\bNotion (?:could not be reached|did not answer)\b(?! \(HTTP)/,
  /\bcould not (?:be )?read (?:from )?Notion;/,
  /\bNotion\b.*\b(?:URLError|NoAnswer|TimeoutError|RemoteDisconnected|ConnectionResetError|ConnectionAbortedError|ConnectionRefusedError|SSLEOFError|IncompleteRead|gaierror)\b/,   // words-ok: the error class names in our own engine's lines, never words of a web page
];
/** Whether one warning line says only that no answer came from Notion (never for a 4xx, a 429, a 5xx or a refused token). */
export const isDropout = line => NO_ANSWER.some(pattern => pattern.test(String(line)));

/** When Notion last answered a request with success, from the request log's last lines (lib/request-log.js has the format); 0 when unknown. */
export function lastAnswerAt(file = logPath()) {
  let handle;
  try {
    handle = fs.openSync(file, 'r');
    const size = fs.fstatSync(handle).size, buffer = Buffer.alloc(Math.min(size, TAIL_BYTES));
    fs.readSync(handle, buffer, 0, buffer.length, size - buffer.length);
    const line = buffer.toString('utf8').split('\n').findLast(each => /^2\d\d$/.test(each.split('\t')[4] || ''));
    return line ? Date.parse(line.split('\t')[0]) || 0 : 0;
  } catch { return 0; } finally { if (handle !== undefined) fs.closeSync(handle); }
}

/**
 * Notes one awake run that got no answer from Notion, and says whether Notion is now staying unreachable: LASTING_RUNS such runs over LASTING_MS or more,
 * with no successful answer between them. The streak is kept in the app's data folder. A state that cannot be read or written answers true: better told than hidden.
 */
export function stayingUnreachable(storage, {now = Date.now(), answeredAt = lastAnswerAt()} = {}) {
  try {
    let state = null;
    try { state = JSON.parse(storage.readText(STATE) || 'null'); } catch { /* a broken file starts a new streak */ }
    if (!(state?.since && state.last) || answeredAt > state.last || now - state.last > FORGET_MS) state = {since: now, runs: 0};
    state = {since: state.since, last: now, runs: state.runs + 1};
    storage.writeText(STATE, JSON.stringify(state));
    return state.runs >= LASTING_RUNS && now - state.since >= LASTING_MS;
  } catch { return true; }
}
