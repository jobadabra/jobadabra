// Owns: reading the engine's output lines and the task catalog: TASKS and taskName, isDataLine, isProgressStep, STATUS_LINE, keepRunLine,
// leadStepOf, HEARTBEAT_MS, quietText, and what a finished log yields (appMessage, taskSummary, failedLine).
// Guarded by: test/unit/main/progress-step.test.js, test/unit/main/data-lines.test.js, test/unit/renderer/live-status-line.test.js, test/unit/main/run-kinds.test.js, test/unit/renderer/engine-message-contract.test.js, test/unit/renderer/live-updates.test.js.
// Split out of pipeline.js (a pure move); pipeline.js re-exports everything.
import {readable} from './pipeline-env.js';
import {CRASH_LINE} from './crash-line.js';
import {MACHINE_LINE} from '../renderer/run-lines.js';

// How long a run was silent, for the watchdog's message: minutes for a real run, seconds when the journey shortens the limit.
export const quietText = ms => (ms < 90 * 1000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`);
// A line that is a JSON object is the engine's answer for the app ({"ok": true, "name": "Indeed", "jobs": 98, …}), not words for a person: it never
// becomes a task's step, its log or the window's live log (7 Oct 2026: Find jobs using your browser' banner showed it). The command's stdout still has it for its caller.
export function isDataLine(line) {
  const text = String(line).trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return false;
  try { return typeof JSON.parse(text) === 'object'; } catch { return false; }
}
// A one-off job the Actions page (or its Telegram command) starts: an insight, the weekly report, today's list,
// finding new employers. Tracked like a search, so Recent activity shows it running, then its result line
// (the one the pipeline prints, e.g. "Insight sent: Skills — …") and its Notion ⏱️ Search runs row.
export const TASKS = {
  insight: {name: 'Insight', result: /^(Insight sent: |Insight: )/},
  weekly: {name: 'Search analysis', result: /^Weekly report sent: /},
  kits: {name: 'Apply readiness on the top matches', result: /^(?:Applications|Kits) ready: |^Apply readiness: /},
  visits: {name: 'Find jobs using your browser', result: /^Read \d+ of \d+ sites?/},
  tailor: {name: 'Tailor CV + cover letter', result: /^Tailored \d+ of \d+ CV/},
  today: {name: "Today's list", result: /^(Digest ready: |No new jobs since|Sent \d+ Telegram message)/},
  // The older wording, and the card's second line: "7 checked · 7 new to the search · 2 new sources" (counts between the two may come and go; 3c45aa3 added one).
  scout: {name: 'More employers', result: /Source scout(<\/b>)? · checked|^Source scout is off|^\d+ checked · (?:.* · )?\d+ new sources?\b/},
};
const NAMES = {mail: 'Gmail check', rescore: 'Re-score'};   // tracked tasks that are not one of the Actions' TASKS
/** A tracked task's kind -> its English name, for log lines, stored rows and the quit question; a kind with no name of its own reads as Find jobs. */
export const taskName = kind => TASKS[kind]?.name || NAMES[kind] || 'Find jobs';
export function failedLine(log) {
  const line = (log || []).map(String).find(entry => /^\s*✗ \S/.test(entry));
  return line ? line.replace(/^\s*✗\s*/, '').replace(/: skipped, you can close its tab$/, '').slice(0, 240) : undefined;
}
// Without Telegram the pipeline prints its message between <<<message / message>>> (src/telegram.py to_app);
// the last one, as plain text (Telegram HTML removed), is what the app shows as the result.
export function appMessage(log) {
  const end = log.lastIndexOf('message>>>'), start = log.lastIndexOf('<<<message', end);
  if (end < 0 || start < 0) return null;
  return readable(log.slice(start + 1, end).join('\n')).trim().slice(0, 6000) || null;
}
// The result line a task printed, made readable: "Insight sent: Skills — Go in 40% (0.012 USD)" -> "Skills — Go in 40%".
export function taskSummary(kind, log) {
  const line = log.filter(entry => TASKS[kind]?.result.test(entry)).pop();
  return line ? readable(line).replace(/^(Insight sent|Weekly report sent|Insight|Apply readiness): /, '')
    .replace(/^🔎 Source scout · /, '').replace(/\s*\([\d.]+ USD\)$/, '').trim() : null;
}
// A line of the engine's output that says what it is doing now (the banner's and the activity's step): not an indented line, a warning, a long line, or the traceback
// and exception line of a crash (its row is still being closed while those print, and the run shows as running until then), or a Claude Code timing line
// (7 Oct 2026: "Claude Code haiku: answered in 146 s…" stood as the search's step for 10 min while it sorted job titles).
// A machine line (run-lines.js MACHINE_LINE: "Run counts: looked=…") is not one either: the step stays the last readable one (#3923, 12 Nov 2026).
export const isProgressStep = line => !/^\s|^Warning|^Cronjob run logged|^Claude Code \S+: answered in /.test(line) && line.length < 120 && !CRASH_LINE.test(line) && !MACHINE_LINE.test(line);

// Lines an engine run prints for the app or a log, never as its answer to the person: its run row, the job it logged, a warning, an indented line.
const BOOKKEEPING = /^(?:\s|Cronjob run logged|Job logged: |Warning|Claude Code \S+: answered in |<<<message|message>>>)/;
/**
 * The last line an engine run said to the person (`output`: its stdout, or its lines) -> readable text, or '' when it said nothing: then the caller shows its own plain words.
 * Why (14 Dec 2026): "Add a job" showed "Cronjob run logged: store:cron_runs/…" in red. The AI had failed, the crash went to stderr, and each caller took whatever line
 * was last on stdout. A crash anywhere in the output means the run never got to its answer, so the line before it (a step) is not one either.
 */
export function saidLine(output) {
  const lines = (Array.isArray(output) ? output : String(output || '').split('\n')).flatMap(line => String(line).split('\n')).map(line => line.trimEnd()).filter(Boolean);
  if (lines.some(line => CRASH_LINE.test(line))) return '';
  return readable(lines.findLast(line => !BOOKKEEPING.test(line) && !MACHINE_LINE.test(line) && !isDataLine(line)) || '');
}

// STATUS_LINE and keepRunLine: shared with the window's own live log (renderer/run-lines.js).
export {STATUS_LINE, keepRunLine} from '../renderer/run-lines.js';
// The Log box's live step for a line of engine output: a "⏳ …" step as written, or the wait for the run lock as a plain sentence
// ("Waiting for a discover run started 14:27 to finish · 2 min"); null for anything else. 6 Oct 2026: a log sat on "Starting… 76 s" behind a
// background search, because that wait line is not a "⏳" step.
export function leadStepOf(line) {
  const step = /^⏳\s*(.+)/.exec(line);
  if (step) return step[1];
  const wait = /^Another Jobadabra search is running .*?waiting for (.+?)(?: \(pid \d+\))?; waited (\d+) min/.exec(line);
  return wait ? `Waiting for ${wait[1]} to finish${+wait[2] ? ` · ${wait[2]} min` : ''}` : null;
}
export const HEARTBEAT_MS = {every: 15 * 1000, quiet: 30 * 1000};
