// Owns: the tracked tasks the Mac starts: refresh (Find jobs), scoreQueue (the scores after it), rescore (Re-score), syncMatches, checkMail, scout, work, task, scoreVisits, mailResult.
// Each runs its engine commands through run() and is queued, shown and recorded by tracked() (pipeline-queue.js).
// Guarded by: test/unit/renderer/mail-report.test.js, test/unit/main/run-join.test.js, test/unit/main/run-note.test.js, test/unit/renderer/run-cards.test.js, test/unit/main/run-kinds.test.js, test/unit/main/stop-task.test.js.
// Split out of pipeline.js (a pure move); pipeline.js re-exports everything.
import {osText} from '../i18n/platform.js';
import {cadence} from './cadence.js';
import {t} from '../i18n/native.js';
import {awakeSinceWake, sleptMs} from './awake.js';
import {finishSearch} from './search-retry.js';
import {engineOf, familyOfEngine} from './ai/names.js';
import {settleOwed} from './ai-owed.js';
import {deliveryProblem, mailProblem as mailProblemFrom} from './run-result.js';

import {nextTry, taken} from './ai-retry.js';
import {sentEnv} from './sent-jobs.js';
import {aiReadyOf, dailyArgs, insightArgs, mailArgs, SCOUT_BUDGET_S, SEARCH_BUDGET_S, scoreQueueArgs, syncMatchesArgs, deliveryReady, triggerEnv, visitsArgs} from './pipeline-args.js';
import {appMessage, failedLine, taskSummary} from './pipeline-lines.js';
import {running, stopTask, tracked} from './pipeline-queue.js';
import {LIMITS, run, stopChild} from './pipeline-run.js';
import {weeklyLine} from './weekly-line.js';
import {searchSteps} from './search-steps.js';
import {searchDone} from './search-report.js';
import {searchFlow} from './search-flow.js';
import {mailFlow} from './everyday-flows.js';
import {offer as offerBrowserReads} from './refused-offer.js';
import {save as saveNextStep} from './next-step.js';
import {besideSteps, linkedinTurn} from './search-beside.js';
import {readAhead, stopReadAhead} from './read-ahead.js';
import {JOB_STOPPED} from './run-failure.js';

// What a search-kind row says when it ends: the digest problem, and the counts of the run's own summary (data/reports/last-run.json) when it is this run's.
// queues({stopped}, scored): whether the scoring queue starts after this search; then its "none scored this run" warning says the jobs are scored next (scoredNext).
const searchSummary = (storage, queues = () => false) => (record, log, outcome = {}) => {
  const problem = deliveryProblem(log);   // the digest the bot could not deliver: said on the run, not only as "Failed"
  let summary = {};
  try { summary = JSON.parse(storage.readText('data/reports/last-run.json')); } catch {}
  const fresh = summary.started_at && Date.parse(summary.started_at) >= record.id - 60000;
  return {...(problem ? {problem} : {}), ...(fresh ? {found: summary.jobs ?? null, feeds: summary.feeds ?? null, new: summary.new ?? 0, changed: summary.changed ?? 0,
    scored: summary.score?.done ?? summary.score?.scored ?? null, usd: summary.usd ?? 0,
    warnings: scoredNext(summary.warnings || [], queues(outcome, Number(summary.score?.done ?? summary.score?.scored) || 0))} : {})};
};
/**
 * The engine's "N job(s) waiting, none scored this run" (src/daily_helpers.py none_scored), said as "none scored yet: they are scored next" when the scoring queue really starts after the search.
 * If the queue scores none either, its own ending is the alert, as before (search-flow.js queueEnding).
 * Why (A306, 24 Dec 2026, coordinator 27: "say 'none scored yet, they are scored next' only when the score run really was started"): a caught-up search said 0 of 769 scored while its queue scored 32 minutes later.
 */
export const scoredNext = (warnings, queued) => (queued ? warnings.map(line => String(line).replace(/^(\d+ job\(s\) waiting), none scored this run$/, '$1, none scored yet: they are scored next')) : warnings);
// What runs after a Find jobs and its score queue end on this Mac (lib/auto-check.js: up to 5 new Strong matches checked); after the queue, since both use the engine.
const afterSearch = new Set();
/** Adds `fn` to run once each Find jobs and its score queue end (not after a stopped search); a throwing `fn` is ignored. Returns the function that removes it. */
export const whenSearchEnds = fn => { afterSearch.add(fn); return () => afterSearch.delete(fn); };
/** Runs `hooks` once a search's run `done` and its score `queue` end: nothing after a stopped search or one with no run; a throwing hook is ignored. Resolves when all ended (false when none ran). Guard: test/unit/main/auto-check.test.js. */
export const runAfterSearch = (done, queue, hooks = afterSearch) => (done?.run && !done.run.stopped
  ? Promise.resolve(queue).catch(() => null).then(() => Promise.all([...hooks].map(fn => Promise.resolve().then(fn).catch(() => null)))).then(() => true) : Promise.resolve(false));
// note: what this search is for beyond a refresh ("Search wider"), shown on its row from queued to finished.
export function refresh(storage, onLine, mode = 'run', trigger = 'you', {note = '', employers = false} = {}) {
  const send = deliveryReady(storage);   // Why (2 Dec 2026, owner): the queue inherits the search's channel choice captured when that search starts.
  // A Find jobs press ends the scoring queue of the search before it: the engine runs one process at a time, and the new search scores the waiting jobs first itself.
  if (running()?.note === SCORE_QUEUE_NOTE) stopTask();
  let left = 0, waits = false, unusable = false;   // found jobs this search said it did not score; whether it kept jobs or postings waiting for the check after it
  const seen = line => { left = waitingOf(line) ?? left; waits = waits || waitsOf(line); unusable = unusable || answersUnusable(line); };
  const health = searchFlow(trigger, {ai: () => aiReadyOf(storage)});   // how the search ends, for Flow health
  const queueOf = (run, scored) => queueMax({left, waits, scored, stopped: !!run?.stopped || unusable, ai: aiReadyOf(storage)});   // one decision: the warning's words and the queue's start
  return tracked(storage, 'search', trigger, onLine, (tee, signal) => { health.begin(); return searchOnce(storage, line => { seen(line); tee(line); }, mode, trigger, {employers, signal, note}); }, {mode}, searchSummary(storage, (run, scored) => queueOf(run, scored) > 0), {note})
    .then(done => {
      const max = done?.run ? queueOf(done.run, Number(done.run.scored) || 0) : 0;
      settleOwed(storage, done?.run, {max: SCORE_CEILING - (Number(done?.run?.scored) || 0), send, search: true});   // cut off by the AI: owed, made when it is back (lib/ai-owed.js)
      const queue = max ? scoreQueue(storage, onLine, trigger, {max, send}).catch(() => null) : null;
      void health.end(done?.run, queue);
      void runAfterSearch(done, queue);   // a stopped search starts nothing after it
      return done;
    });
}
/** Whether a line says the person's AI gave answers nothing could use (src/ai/providers/contract.py AiUnusable): its queue would only fail again, so the card asks what next (owner, 14 Dec 2026). */
export const answersUnusable = line => /^AI stopped: .+(?:'s answers could not be used|key reached its (?:free )?limit|is too old for Jobadabra)/.test(String(line));
// The engine's own lines for found jobs a search did not score (src/daily_search_scoring.py score_batches, src/press/clock.py).
const WAITING = /^⏱ (?:Time is up for this refresh: )?(\d+) (?:found )?job\(s\) (?:wait for the next refresh|left for the next one)/;
const SCORE_CEILING = 60;   // scores one Find jobs run makes, the search and its queue together (pipeline-args.js --score-max)
/** How many found jobs a search's line says it did not score -> a number, or null for any other line. */
export const waitingOf = line => { const waits = WAITING.exec(String(line)); return waits ? Number(waits[1]) : null; };
// The engine's lines for jobs a search read and had no time to judge (src/sources/waiting_jobs.py SAID) and for postings it had no time to read (src/press/clock.py later).
const WAITS = /^(?:Waiting to be checked after this search: \d+ job|⏱ Time is up \(.*\) for descriptions: )/;
/** Whether a search's line says it kept work for the check after it (jobs to judge, postings to read). */
export const waitsOf = line => WAITS.test(String(line));
/**
 * How many scores the queue after a search may make -> 0 when it must not start: nothing waits (no unscored job, no job to check, no posting to read), the person
 * stopped the search, no AI, or the search already made the run's 60.
 * Why `waits` (12 Nov 2026, owner, asked via AskUserQuestion: "Yes, build it (Recommended)"): the queue also judges what the search read too late and reads the postings a
 * score needs; a Paris search listed 30 jobs, 23 without their posting, said no "jobs left" line, and the queue never started.
 */
export const queueMax = ({left, waits = false, scored, stopped, ai}) => ((left > 0 || waits) && !stopped && ai ? Math.max(0, SCORE_CEILING - scored) : 0);
export const SCORE_QUEUE_NOTE = 'Scoring the jobs it found';
export const SCORE_QUEUE_END = 'Score queue: done';
/** How many jobs the queue's own line says wait for a score, this round and after it -> a number, or null for any other line. */
export function listedOf(line) {
  const said = /^Score queue: (\{.*\})$/.exec(String(line));
  try { const {queue, left} = JSON.parse(said[1]); return queue.length + left; } catch { return null; }
}
/**
 * The scoring queue: when a Find jobs run ends with found jobs it did not score, their scores go on by themselves, best places first (engine mode score), up to the
 * run's ceiling of 60 with the search's own scores; the jobs past it stay listed with "Score". The automatic queue inherits search delivery; a person's Score press stays local.
 * Why (11 Nov 2026, owner, asked via AskUserQuestion: "After the run, own queue (Recommended)"; "Keep 60, rest show 'Score' (Recommended)"): a search finds 170-280
 * jobs in a person's places and scored 9-32 of them in its 3 minutes; the rest waited for another press.
 * Invariant: its last line is SCORE_QUEUE_END however it ended (done, stopped, failed), so the window's queue state (renderer/pages/score-queue.js) always clears.
 * Its row is of kind 'today' (a list refresh) but it is its own task (key 'score'): it waits its turn behind a visits read, never joins one, and none joins it.
 */
export function scoreQueue(storage, onLine, trigger = 'you', {max = SCORE_CEILING, send = false, aiEnv = {}} = {}) {   // aiEnv: Built-in AI for this one run (lib/ai-free.js oneRun)
  let listed = null;   // jobs the engine said wait for a score; 0 = nothing left
  return tracked(storage, 'today', trigger, onLine, async tee => {
    try {
      const heard = line => { listed = listedOf(line) ?? listed; tee(line); };
      const {code, result} = await run(storage, scoreQueueArgs(storage, max, {send}), heard, {...triggerEnv(trigger), ...aiEnv});
      return {ok: code === 0, result};
    } finally { tee(SCORE_QUEUE_END); }
  }, null, () => ({scoreQueue: true}), {note: SCORE_QUEUE_NOTE, key: 'score'})
    .then(done => { settleOwed(storage, done?.run, {max: max - (Number(done?.run?.scored) || 0), send, nothingLeft: listed === 0}); return done; });
}
/**
 * The Re-score run (Jobs call to action, Strategy's notice): new scores for the jobs that already have an old one, and nothing else: no job boards, no
 * employer pages, no new jobs, and not a "search" (lastSearchAt stays). Design (3 Nov 2026, owner): a job already in the list is never re-scored by Find jobs.
 * note: "Re-scoring 75 older scores", shown on its row from queued to finished.
 */
export function rescore(storage, onLine, trigger = 'you', {note = ''} = {}) {
  const mode = 'rescore';
  return tracked(storage, 'search', trigger, onLine, async tee => {
    const {code, result} = await run(storage, dailyArgs(storage, {mode, budget: SEARCH_BUDGET_S}), tee, triggerEnv(trigger));
    return {ok: code === 0, result};
  }, {mode}, (record, log) => ({...searchSummary(storage)(record, log), rescore: true}), {note});   // rescore: its notice is Re-score's, not "Find jobs done, no jobs added"
}
/**
 * Re-score ONE job (the score ring's refresh mark, the job menu's Re-score): the same engine mode as rescore, with the job's code, so there is one way to re-score. Its row is of kind 'rescore',
 * never 'search' or 'today' (the window must not say "Finding jobs" or "Today's list", nor lib/few-jobs.js count it as a jobs check); each job is its own task (key), so a second job waits its turn and never joins the first. Not started again after a quit.
 */
export function rescoreJob(storage, onLine, code) {
  return tracked(storage, 'rescore', 'you', onLine, async tee => {
    const args = dailyArgs(storage, {mode: 'rescore', job: code, budget: SEARCH_BUDGET_S}).filter(arg => arg !== '--send');
    const {code: exit, result} = await run(storage, args, tee, triggerEnv('you'));
    return {ok: exit === 0, result};
  }, null, (record, log) => ({...searchSummary(storage)(record, log), rescoreJob: true}), {note: 'Re-scoring one job', key: `rescore:${code}`});
}
export function syncMatches(storage, onLine, trigger = 'you') {
  return tracked(storage, 'search', trigger, onLine, tee => run(storage, syncMatchesArgs(), tee, triggerEnv(trigger))
    .then(({code, result}) => ({ok: code === 0, result})), {mode: 'today'}, () => ({}));
}
// A check that ended normally (exit 0, so a GitHub run isn't marked crashed) without reading the mail: why, or null.
export function mailProblem(stdout, result, family = 'claude') {
  return mailProblemFrom(stdout, result, family);
}
/** Runs one tracked Gmail check. `execute` can stand in for the engine in an offline test. */
export function checkMail(storage, onLine, trigger = 'you', {execute = run, sinceLast = false, since = 0} = {}) {
  let off = false, problem = null, sleepAtStart;
  const health = mailFlow(trigger);   // how the check ends, for Flow health
  const done = tracked(storage, 'mail', trigger, onLine, async (tee, signal) => {
    sleepAtStart = sleptMs();
    health.begin();
    // Reserve a few seconds for the check to report the read it had to leave for later.
    const readBudget = Math.max(0, (LIMITS.totalMs - LIMITS.checkMs) / 1000);
    const {code, stdout, result} = await execute(storage, [...mailArgs(storage, Date.now(), {sinceLast, since}), '--read-budget', String(readBudget)], tee, {...triggerEnv(trigger), ...sentEnv(storage)});
    off = /Gmail \+ Calendar is off/.test(stdout);
    problem = code === 0 ? mailProblem(stdout, result, familyOfEngine(engineOf(storage))) : null;
    // lastMailAt paces the schedule (a failed or "not connected" check waits for the next time too);
    // lastMailOkAt sets how far back the next check looks: only a check that read the mail moves it.
    const at = new Date().toISOString();
    const ok = code === 0 && !problem && !signal.aborted;
    storage.saveSettings({lastMailAt: at, ...(ok && !off ? {lastMailOkAt: at} : {})});
    return {ok, result};
  }, {}, (record, log) => {
    const endedAt = Date.now(), slept = sleptMs(endedAt) - sleepAtStart;
    return {...mailResult(log), off, problem, ...(slept > 0 ? {sleptMs: slept, awakeAfterSleepMs: awakeSinceWake(endedAt)} : {})};
  }, {quiet: sinceLast || !!since});   // the check after a sent application, or after a push, says nothing when it starts, only what it finds (A182)
  void done.then(answer => health.end(answer?.run), () => {});
  return done;
}
// What a Gmail check recorded and its "Mail: …" summary line (also read from GitHub runs' logs, cloud-runs.js).
const UPDATED_JOB = 'Updated job: ';
export function mailResult(log) {
  const start = log.indexOf('Updates:');
  // The update lines sit between "Updates:" and the "Mail: …" summary; what follows (the run-log link) isn't one.
  const after = start < 0 ? [] : log.slice(start + 1);
  const end = after.findIndex(line => /^Mail: /.test(line));
  const updates = (end < 0 ? after : after.slice(0, end)).filter(line => /^\S/.test(line) && !/^Cronjob run logged/.test(line));
  const job = log.find(line => line.startsWith(UPDATED_JOB))?.slice(UPDATED_JOB.length).trim();   // src/ai/mail.py: said only for a check with one update (A197)
  return {updates, summary: log.filter(line => /^Mail: /.test(line)).pop() || null, ...(job && updates.length === 1 ? {updateJob: job} : {})};
}
/**
 * Checks the companies of a page the person pasted (Employers → Add from a page; src/scout_paste.py). The only employer check with a run of its own: every other one is the last
 * step of Find jobs (lib/search-steps.js). `paste`: the file holding the page.
 */
export function scout(storage, onLine, trigger = 'you', {paste = ''} = {}) {
  const send = deliveryReady(storage) ? ['--send'] : [];  // no Telegram: the app shows it
  storage.saveSettings({lastScoutAt: new Date().toISOString()});
  return task(storage, 'scout', ['src', 'scout', ...send, '--log-run', ...(paste ? ['--paste-file', paste] : []),
    '--budget', String(SCOUT_BUDGET_S)], onLine, trigger, paste ? {note: 'Companies from a page you pasted'} : {});
}
// The day's insight when it is due, asked by the schedule while our servers run the search (lib/one-place.js); its time marks the ask so it is made once per UTC day (lib/schedule.js insightDue).
export function insight(storage, onLine, trigger = 'schedule') {
  if (!aiReadyOf(storage)) return Promise.resolve({ok: true, skipped: true});   // no AI set up: nothing to ask (a scheduled search's --insight has the same gate); asked again next tick
  storage.saveSettings({lastInsightAt: new Date().toISOString(), insightRetry: taken(storage.settings().insightRetry)});   // this run is that try: no longer due while it runs (Claude review of #4713)
  return task(storage, 'insight', insightArgs(storage), onLine, trigger, {ended: insightEnded(storage)});
}
/** What an ended insight leaves behind, for task()'s `ended`: a busy AI is asked again by itself and the run says when (`retryAt`); a run that worked or was stopped is not. Keeps the time and the day's count in settings. */
export function insightEnded(storage) {
  const before = storage.settings().insightRetry || null;
  return (outcome, log) => {
    const retry = nextTry(outcome, log, before);
    storage.saveSettings({insightRetry: retry || taken(before)});   // the day's count stays; only the time goes
    return retry ? {retryAt: retry.at} : {};
  };
}
// The signed-in LinkedIn read on schedule while our servers run the search (lib/schedule.js linkedinDue); what it finds is scored into this Mac's store.
export function linkedinRead(storage, onLine, trigger = 'schedule', {start = work, turn = linkedinTurn} = {}) {
  if (!turn(storage)) return Promise.resolve({ok: true, skipped: true});   // off, signed out, paused, or today's two turns used
  // Nothing is marked until LinkedIn is opened: a run that waits, is joined to another or is ended with the app is asked again at the next check.
  return start(storage, 'today', onLine, async (tee, signal) => {
    const read = turn(storage);
    if (!read) return true;
    let opened = false;
    const mark = at => storage.saveSettings({linkedinScheduledAt: new Date(at).toISOString()});
    try { await read(tee, signal, () => { opened = true; mark(Date.now()); }); }
    finally { if (!opened) mark(Date.now() - (cadence(storage.settings()).search - 1) * 3600 * 1000); }   // it ran and never got there (no searches, no browser, Stop): again in an hour
    return true;
  }, trigger);
}
// A tracked task whose work is the app's own code, not an engine command (Tailor CVs): the same banner, live log, history row and result line. Not resumed after a restart.
// Stop (owner, 7 Oct 2026: "I miss a Stop button"): doWork gets an AbortSignal and ends at its next step; the engine commands it runs are ended as for any task.
export function work(storage, kind, onLine, doWork, trigger = 'you') {
  // A task that failed says why: its first "✗ <what>: <why>" line (7 Oct 2026: a browser run where Tiffany never started read "stopped
  // unexpectedly · No final result was recorded", though its reason was right under it).
  // `doWork` returns true/false, or {ok, made}: made = how many things the run made (Tailor CVs: CVs). The row keeps it, so a run that made none never links to "what it made" (#3639).
  let made = null;
  return tracked(storage, kind, trigger, onLine, async (tee, signal) => {
    const out = await doWork(tee, signal);
    if (out && typeof out === 'object') { made = Number(out.made) || 0; return {ok: !!out.ok}; }
    return {ok: !!out};
  }, null, (record, log) => ({summary: taskSummary(kind, log), message: appMessage(log), ...(made === null ? {} : {made}), ...(record.ok ? {} : {problem: failedLine(log)})}));
}
/** One engine command as one row of the run history: `args` is the command, `kind` names the row, `onLine` gets its log lines as they come. Resolves to the finished run record; a command
 *  that fails gives a record with ok false, never a throw. `ended({ok, stopped}, log)` returns extra fields for that record once the command is over (Insight's next try, lib/ai-retry.js). */
export function task(storage, kind, args, onLine, trigger = 'you', {note = '', ended = () => ({})} = {}) {
  return tracked(storage, kind, trigger, onLine, async tee => {
    const monday = await weeklyLine(args);
    const {code, result, stdout} = await run(storage, args, tee, {...triggerEnv(trigger), ...monday.env});
    monday.after(stdout);
    return {ok: code === 0, result};
  }, {args}, (record, log, outcome) => ({summary: taskSummary(kind, log), message: appMessage(log), ...ended(outcome, log)}), {note});
}
function searchOnce(storage, onLine, mode, trigger = 'you', {employers = false, signal = null, note = ''} = {}) {
  return (async () => {
    stopReadAhead(stopChild);   // the last scheduled search's extra reading: this search has the network to itself
    const startedAt = new Date().toISOString();   // "Your search changed" compares with when a refresh began, not ended (renderer/search-changed.js)
    // LinkedIn jobs (switch on, lib/linkedin-headless.js) is read beside the engine's steps on the press's own clock, for a person's own press only (ownPress); otherwise this is just searchSteps.
    const steps = () => searchSteps(storage, onLine, mode, trigger, undefined, {employers});
    const {code, result, endedByTime, newEmployers} = await besideSteps(storage, onLine, signal, {mode, trigger, employers, note}, steps);
    const unreached = await finishSearch(storage, {trigger, code, result, startedAt});
    if (unreached) {   // nothing to offer, plan or read ahead from a search that reached nothing
      searchDone({startedAt, ok: false, stopped: false, trigger, endedByTime: false});
      return {ok: false, result: null, notRun: true, unreached: t('native.searchUnreached')};
    }
    searchDone({startedAt, ok: code === 0, stopped: code === null, trigger, endedByTime: !!endedByTime});
    if (code !== null) offerBrowserReads(storage, run).catch(() => {});   // the run offers "Find jobs using your browser" for the sites that refused it; it never reads them (lib/refused-offer.js)   // the search report (lib/search-report.js), when Technical reports are on
    void readAhead(storage, {trigger, code}, run);   // a scheduled search's sites not reached are downloaded for the next one (lib/read-ahead.js)
    if (code !== null) saveNextStep(storage, run).catch(() => {});   // the finished run's card says what comes next, from the engine's saved plan (lib/next-step.js, plan P3)
    return {ok: code === 0, result, endedByTime: !!endedByTime, newEmployers, notRun: code === JOB_STOPPED};
  })();
}

export function scoreVisits(storage, onLine, trigger = 'you') {
  return tracked(storage, 'today', trigger, onLine, async tee => {
    tee(osText('Scoring the jobs read in Chrome, on this Mac…', process.platform));
    const {code, result} = await run(storage, visitsArgs(storage), tee, triggerEnv(trigger));
    return {ok: code === 0, result};
  }, null, () => ({}), {first: true});
}
