// The Find jobs progress as one compact row (owner, 9 Dec 2026, sketch "Find jobs progress: one compact row": "From a 290 px card to a 52 px row. Same information:
// what runs, how far, the sources, the live log. The log opens under the row and the row itself never grows"). Pure: the card's model (find-card-model.js findCard)
// in, the row's words out. Drawn by pages/find-row.js. Guarded by: test/unit/renderer/find-row.test.js.
// Every number comes from the run's own log and record: the employers from the engine's "N of M" ticker, the job boards from its "Job boards first: reading …: A, B"
// and per-board "Job boards found: A N job(s)" lines, the jobs added from its "Added N new job(s)" lines (the run's own count once done), the strong ones from the list.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {number} from '../i18n/format.js';
import {employersRead, laneChips, limitWords, partialSites, stepChips} from './find-card-model.js';

const READING = /^Job boards first: reading [^:]*: (.+)$/;
const BOARD_READ = /^Job boards found: (.+?) \d+ job\(s\)/;
const BOARDS_DONE = /^Job boards: done\b/;
const names = list => list.replace(/\([^)]*\)/g, '').split(',').map(name => name.trim()).filter(Boolean);
/** The job boards this run reads as {done, total}, from the engine's own lines; null when it never named them (no number is invented). */
export function boardsRead(log = []) {
  const all = new Set(), read = new Set();
  let finished = false, m;
  for (const raw of log) {
    const line = String(raw);
    if ((m = READING.exec(line))) names(m[1]).forEach(name => all.add(name));
    else if ((m = BOARD_READ.exec(line))) read.add(m[1].trim());
    else if (BOARDS_DONE.test(line)) finished = true;
  }
  if (!all.size) return null;
  const done = finished ? all.size : [...all].filter(name => read.has(name)).length;
  return {done, total: all.size};
}

// The sources that wait or rest (a pending step, the web search rested until a day): the row says "+N later", their names in its tooltip.
const later = chips => chips.filter(chip => chip.state === 'pending' || chip.state === 'skipped').map(chip => (chip.note && chip.state === 'skipped' ? `${chip.label} (${chip.note})` : chip.label));
// The sources that ran and gave no answer (the web search, a lane such as LinkedIn): "N didn't answer" on the done row, each named in Details' tooltip.
const failedOf = chips => chips.filter(chip => chip.state === 'failed').map(chip => chip.label);
const BOARD_FAILED = /^Warning: free job API (.+?): /;
const boardsFailed = log => [...new Set(log.map(line => (BOARD_FAILED.exec(String(line)) || [])[1]).filter(Boolean))];
const minutes = run => {
  const ms = Date.parse(run?.endedAt) - Date.parse(run?.startedAt);
  return Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.round(ms / 60000)) : 0;
};
/** "80 employers, 4 job boards": the sources a run reads, from what it said; '' when it named none. */
export function sourcesWords(employers, boards) {
  const parts = [];
  if (employers?.total) parts.push(t('pagesFindRow.employersTotal', {count: employers.total, amount: number(employers.total)}));
  if (boards?.total) parts.push(t('pagesFindRow.boardsTotal', {count: boards.total, amount: number(boards.total)}));
  return parts.join(', ');
}

/**
 * The row for a card model: {kind: running|starting|done|problems|failed|refused, title, parts: [{label, value?, strong?, tone?}], later: [names], log: [newest first, ≤ 4],
 * bar: {percent}|{sliding: true}, actions}. `log`: the running search's log; `run`: the finished run (startedAt, endedAt, log); `strong`: the strong matches among the jobs
 * it added (jobs-view.js lastRunNew), or null; `checking`: the jobs the queue still checks after it (score-queue.js checkQueue).
 * The empty first run's big card and the hidden idle card are not rows: null.
 */
export function findRow(model, context = {}) {
  const draw = model && ROWS[model.state];
  return draw ? draw(model, context) : null;
}

const nOfM = (label, {done, total}) => ({label, value: t('pagesFindRow.nOfM', {done: number(done), total: number(total)})});
const sourcesPart = (employers, boards) => { const words = sourcesWords(employers, boards); return words ? [{label: words}] : []; };

// A running search: what it reads and how far, or "Starting" with the sources it named while it has no count yet.
function searchingRow(model, {log = []} = {}) {
  const employers = model.employers || employersRead(log || []), boards = boardsRead(log || []);
  const starting = !employers && !model.added && !boards?.done;
  const parts = starting ? [{label: t('pagesFindRow.starting')}, ...sourcesPart(employers, boards)] : [
    ...(employers ? [nOfM(t('pagesFindRow.employers'), employers)] : []),
    ...(boards ? [nOfM(t('pagesFindRow.jobBoards'), boards)] : []),
    ...laneChips(log || []).filter(chip => chip.state === 'active').map(lane => ({label: lane.label})),   // a lane at work (LinkedIn: search 1 of 3)
    ...(model.added ? [{label: t('pagesFindRow.soFar', {count: model.added, amount: number(model.added)})}] : []),
  ];
  const bar = employers ? {percent: Math.max(2, Math.min(100, Math.round(100 * employers.done / (employers.total || 1))))} : {sliding: true};
  return {kind: starting ? 'starting' : 'running', title: t('pagesFindRow.finding'), parts, later: starting ? [] : later(model.chips || []),
    log: [...(model.lines || [])].reverse().slice(0, 4), bar};
}

// What went wrong in a finished search: the time limit, and the sources that did not answer.
function problemsOf(model, log) {
  const silent = [...boardsFailed(log), ...failedOf(stepChips(log))];
  return [...(model.partial ? [limitWords(model.partial || partialSites(log))] : []),
    ...(silent.length ? [t('pagesFindRow.noAnswer', {count: silent.length, amount: number(silent.length)})] : [])];
}

// A finished search: new jobs, strong ones, then its problems in warn, else the sources it read and its minutes.
function doneRow(model, {run = null, strong = null, checking = 0, few = false} = {}) {
  const log = run?.log || [], added = model.added || 0, problems = problemsOf(model, log), took = minutes(run);
  const quiet = problems.length ? problems.map(words => ({label: words, tone: 'warn'}))
    : [...sourcesPart(employersRead(log), boardsRead(log)), ...(took ? [{label: t('pagesFindRow.minutes', {count: took, amount: number(took)})}] : [])];
  const parts = [{label: added ? t('pagesFindRow.newJobs', {count: added, amount: number(added)}) : t('pagesFindRow.noNewJobs')},
    ...(added && strong != null ? [{label: t('pagesFindRow.strong', {count: strong, amount: number(strong)}), strong: true}] : []),
    ...(few ? [{label: t('pagesReport.fewer')}] : []), ...quiet, ...(checking ? [{label: t('pagesJobsHelp.checkLead', {total: checking})}] : [])];
  return {kind: problems.length ? 'problems' : 'done', title: t('pagesControlStatus.searchDone'), parts, later: [], log: [],
    actions: {details: true, show: added, dismiss: true}};   // every finished search (owner, 21 Dec 2026): See full report, else the run in Reports → Run history
}

const ROWS = {
  searching: searchingRow,
  done: doneRow,
  failed: model => ({kind: 'failed', title: t('pagesControlStatus.searchStopped'), parts: [{label: model.problem || t('pagesAuditSecond.a101')}, {label: t('pagesFindRow.noNewJobs')}],
    later: [], log: [], actions: {details: true, retry: true, dismiss: true}}),
  refused: model => ({kind: 'refused', title: t('pagesControlStatus.findNotStarted'), parts: [{label: model.problem || ''}], later: [], log: [], actions: {retry: true, dismiss: true}}),
};
