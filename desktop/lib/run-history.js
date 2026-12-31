// Recent activity from the store's run history (Notion ⏱️ Search runs, or the store on this Mac: lib/store `runs`): every run writes
// its record there, wherever it ran (this Mac, the user's GitHub repo, a Telegram button), from the start (Running, with a ⏳ progress
// line) to the end (report, result, technical log). So the app shows the same history as the store and Telegram, and a job running
// elsewhere still shows its progress here. runs.json on this Mac only fills the gap while a record isn't there yet.
import {call} from './notion.js';   // Notion-only: copyLocal() writes this Mac's earlier runs into a connected Notion (migrate.js); the run list is the store's
import {openStore} from './store/index.js';
import {jobFrom} from './job-line.js';
import {partialSearch, runWarned} from '../renderer/run-status.js';   // pure (no DOM): the Actions page and this pop-up must call a run "with warnings" by the same rule
import {asSentence, completionGuide, completionWords, warnedWords} from '../i18n/completion-notices.js';
import {scheduledTarget, scheduledWords} from '../i18n/scheduled-words.js';
import {partialSites, partialWords, readNone} from '../renderer/find-card-model.js';
import {KIND, fromRow, result} from './run-rows.js';
import {endingOf, LOST_WORDS} from './run-ending.js';
import {openedHere} from './opened-rows.js';

export {fromRow, jobFrom, result};

const ids = storage => storage.settings().notionIds || {};

// The latest runs, newest first (null: the store has no run history yet, e.g. Notion not connected).
export const list = (storage, {fetcher, size = 25} = {}) => openStore(storage, {fetcher}).runs.list({size});

// A run the watchdog stopped (a silent AI) was killed, and a killed Python cannot close its own record: it would stay "Running" and the app would show the task as
// running until it goes stale (3 h). The app closes it: Failed (or `status`), with why. `link`: the run's address (a Notion page URL, or store:cron_runs/<id>).
// Returns whether it changed the record (one the run closed itself on SIGTERM is left alone).
export const closeStopped = (storage, link, reason, {fetcher, status} = {}) => openStore(storage, {fetcher}).runs.close(link, reason, status);

// The jobs the app was running when it quit (queue.json, `interrupted`) are about to start again, and the killed run's row would stay "Running" for up to 3 h: Python can
// close its own row only when it exits by itself. A Mac leaves the orphaned engine running and it finishes; Windows ends the whole process tree, so the row stayed Running
// and the app listed the task as running for hours (the Windows activityfailures run, 3 Oct 2026, #91). The app closes this Mac's matching row first (the new run's row does
// not exist yet). Matched by kind, by a Mac trigger and by the start time (Notion keeps it to the minute); the nearest row wins. Returns the rows it closed.
export async function closeInterrupted(storage, jobs, {fetcher, size = 25, windowMs = 3 * 60 * 1000,
  reason = 'Interrupted: the app was closed before this run finished; it was started again.'} = {}) {
  const wanted = jobs.filter(job => job?.interrupted && (job.queuedAt || job.startedAt));
  if (!wanted.length) return [];
  const rows = (await list(storage, {fetcher, size}) || []).filter(row => row.live && row.where === 'mac');
  const closed = [], taken = new Set();
  for (const job of wanted) {
    const at = new Date(job.queuedAt || job.startedAt).getTime();
    const near = rows.filter(row => !taken.has(row) && row.kind === job.kind && Math.abs(Date.parse(row.startedAt) - at) <= windowMs)
      .sort((a, b) => Math.abs(Date.parse(a.startedAt) - at) - Math.abs(Date.parse(b.startedAt) - at))[0];
    if (!near) continue;
    taken.add(near);
    if (await closeStopped(storage, near.notionUrl, reason, {fetcher})) closed.push({kind: near.kind, pageId: near.pageId, startedAt: near.startedAt});
  }
  return closed;
}

// A run the app stopped without knowing which row was its (an orphaned engine run, lib/orphans.js): the Mac's Running rows that began when it did (Notion keeps the
// minute). `startedAt`: when the run began. Returns the rows it closed.
export async function closeLost(storage, startedAt, reason, {fetcher, size = 25, windowMs = 3 * 60 * 1000} = {}) {
  const rows = (await list(storage, {fetcher, size}) || []).filter(row => row.live && row.where === 'mac' && Math.abs(Date.parse(row.startedAt) - startedAt) <= windowMs);
  const closed = [];
  for (const row of rows) if (await closeStopped(storage, row.notionUrl, reason, {fetcher})) closed.push({kind: row.kind, pageId: row.pageId, startedAt: row.startedAt});
  return closed;
}

// A run whose engine the OS ended (sleep, crash, force-quit with no queued job) keeps Status Running in the store: nothing else closes it (#3025, a Windows tester's footer
// "never finished"). The activity list already reads such a row as lost after LOST_MS (lib/run-rows.js marks it `quiet`); this writes that verdict, on this Mac's own rows only,
// with when it was last heard from. Only rows this computer opened or saw end: every Mac's row says "mac", and another one may be asleep, not gone. A row the run closed itself meanwhile is left alone (runs.close). Returns the rows it closed.
// `locals`: this Mac's own records (runs.json). One that saw the run end says how it ended (A281): the row never says less than the app knows.
export async function closeQuiet(storage, {fetcher, size = 25, locals = []} = {}) {
  const rows = (await list(storage, {fetcher, size}) || []).filter(row => row.quiet && row.where === 'mac');
  const closed = [];
  for (const row of rows) {
    const seen = locals.find(run => run.endedAt && run.notionUrl && pageKey(run.notionUrl) === pageKey(row.notionUrl));
    if (!seen && !openedHere(storage, row.notionUrl)) continue;   // another computer's, or nobody can tell: it is not this one's to close
    const lost = `${LOST_WORDS} ${new Date(row.heardAt).toLocaleString()}.`, {status, reason} = seen ? endingOf(seen) : {status: 'Failed', reason: lost};
    if (await closeStopped(storage, row.notionUrl, reason, {fetcher, status})) closed.push({kind: row.kind, pageId: row.pageId, startedAt: row.startedAt});
  }
  return closed;
}

// ---- Runs made on this Mac that never got a row (before Notion was connected, or a row write that failed) -> ⏱️ Search runs ----
// 7 Oct 2026: runs made while trying the app stayed only in runs.json (listed by merge(), never in Notion or Telegram /status). Each
// finished local run with no row is written as the engine would have (src/notion/cron_runs.py run_page + extra_blocks); a row of the
// same kind that started within 3 minutes is taken as its own instead (its "Cronjob run logged" line was lost). A GitHub run writes its own.
export const MODE = {...Object.fromEntries(Object.entries(KIND).filter(([mode]) => !['scheduled', 'first'].includes(mode)).map(([mode, kind]) => [kind, mode])), interviewInsight: 'insight'};
const LOG_LINES = 80;
const rich = value => ({rich_text: value ? [{text: {content: String(value).slice(0, 1900)}}] : []});
const block = (type, content) => ({object: 'block', type, [type]: rich(content)});

// -> {properties, children} of the row for one local run (record as pipeline.js tracked() keeps it).
export function localRow(run, name = kind => kind) {
  const search = run.kind === 'search';
  const fresh = search && run.new != null ? (run.new ? `${run.new} new job${run.new === 1 ? '' : 's'}` : 'nothing new') : null;
  const why = [...(run.log || [])].reverse().find(line => /\bfailed:\s*\S/i.test(line));   // tracked() logs "<task> failed: <error>"
  const summary = run.ok ? (run.summary || run.problem || fresh || 'Done') : (run.problem || run.summary || why || `${name(run.kind)} failed`);
  // The row's Status is what the list and the panel read back (run-rows.js warned): it follows the one rule they share (renderer/run-status.js runWarned), so a run whose log
  // has warning lines (a 429 retried 216 times) is recorded "Warnings", not "OK" (beta 13 Mac+Linux, beta 19 Windows: the list said "With warnings", the panel "Completed").
  const warned = run.ok && (run.problem || run.warnings?.length || runWarned({...run, live: false, waiting: false, off: false}) || partialSearch({...run, live: false, waiting: false, off: false}));   // a run cut at the limit (#3108) is at least amber when only this machine's row is read
  const properties = {
    Run: {title: [{text: {content: `${name(run.kind)} · on this Mac`}}]},
    Started: {date: {start: run.startedAt}},
    'Duration (s)': {number: Math.max(0, Math.round((Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 1000))},
    Mode: {select: {name: MODE[run.kind]}},
    Trigger: {select: {name: run.trigger === 'schedule' ? 'Mac schedule' : 'Mac (you)'}},
    Status: {select: {name: !run.ok ? 'Failed' : warned ? 'Warnings' : 'OK'}},
    'AI cost (USD)': {number: Math.round((run.usd || 0) * 10000) / 10000},
    Summary: rich(fresh && run.ok && !run.summary ? `${fresh}.` : summary),
    ...(search && run.new != null ? {'New jobs': {number: run.new}} : {}),
    ...(search && run.feeds != null ? {Feeds: {number: run.feeds}} : {}),
    ...(run.runId ? {'Run id': rich(run.runId)} : {}),
  };
  const lines = (run.log || []).slice(-LOG_LINES);
  // A run with no message of its own still says what it did: without a Result block its Actions card never filled (18 Oct 2026, a Find jobs run with nothing new).
  const message = String(run.message || summary).split('\n').filter(line => line.trim()).slice(0, 40);
  const children = [block('heading_3', 'Report'), block('bulleted_list_item', summary),
    block('paragraph', 'Run on this Mac before this database had it (Notion not yet connected, or its row could not be written); copied from the app.'),   // about Notion
    ...(message.length ? [block('heading_3', 'Result'), ...message.map(line => block('paragraph', line))] : []),
    ...(lines.length ? [{object: 'block', type: 'toggle', toggle: {...rich(`Technical log (last ${lines.length} lines)`),
      children: Array.from({length: Math.ceil(lines.length / 25)}, (_, i) => ({object: 'block', type: 'code',
        code: {language: 'plain text', ...rich(lines.slice(i * 25, i * 25 + 25).join('\n'))}}))}}] : [])];
  return {properties, children: children.slice(0, 95)};
}

// Writes the rows; `runs`/`save` read and write runs.json (pipeline.runs / saveRuns), `name` a task's name. Each run written (or matched)
// gets its row's notionUrl at once, so merge() shows it once and a retry never writes it twice. -> {written, linked, failed, skipped}
export async function copyLocal(storage, {fetcher, runs, save, name, windowMs = 3 * 60 * 1000} = {}) {
  const token = storage.secret('NOTION_TOKEN'), db = ids(storage).NOTION_CRON_RUNS_DB;
  const out = {written: 0, linked: 0, failed: 0, skipped: 0};
  if (!token || !db) return out;
  const wanted = runs().filter(run => !run.notionUrl && !run.url && run.endedAt && run.startedAt);
  for (const run of wanted) {
    if (!MODE[run.kind]) { out.skipped++; continue; }   // a kind with no Mode in Notion: stays listed from runs.json
    try {
      const at = Date.parse(run.startedAt);
      const {results = []} = await call(token, 'POST', `databases/${db}/query`, {page_size: 5, filter: {and: [
        {property: 'Mode', select: {equals: MODE[run.kind]}},
        {property: 'Started', date: {on_or_after: new Date(at - windowMs).toISOString()}},
        {property: 'Started', date: {on_or_before: new Date(at + windowMs).toISOString()}}]}}, fetcher);
      let url = results[0]?.url;
      if (url) out.linked++;
      else {
        const {properties, children} = localRow(run, name);
        url = (await call(token, 'POST', 'pages', {parent: {database_id: db}, properties, children}, fetcher)).url;
        out.written++;
      }
      save(runs().map(other => other.id === run.id ? {...other, notionUrl: url} : other));   // read again: a run may have ended meanwhile
    } catch {
      out.failed++;   // retried next start (migrate.js); the count goes to the log
    }
  }
  return out;
}

// A run's record: what it produced, its report and its technical log.
export const detail = (storage, id, {fetcher} = {}) => openStore(storage, {fetcher}).runs.detail(id);

// The activity list: Notion's rows, with this Mac's own record where it's the same run (it has the full log and
// the live lines) and this Mac's records Notion doesn't have yet. `pending`: jobs just sent to GitHub that
// haven't opened their row yet ("Starting on GitHub…").
// The page a Notion address points to: its 32-character id, which survives a rename (the title slug in front of it changes when a run's
// row is renamed at the end: "… Jobs check" -> "… Jobs check, 3 new jobs"). Addresses with no id (or a test's short one) compare as written.
const pageKey = url => {
  const clean = String(url || '').replace(/[?#].*/, '');
  return (/([0-9a-f]{32})$/i.exec(clean.replace(/-/g, ''))?.[1] || clean).toLowerCase();
};
// Whether the row never got the run's real end, so its sentence would contradict this Mac's record beside it (A281: one line said "nothing was heard from it", the next "finished at 22:40").
const noEnding = (row, local) => row.live || row.quiet || String(row.result || '').startsWith(LOST_WORDS) || (local.ok && row.ok === false && !row.skipped);
export function merge(notionRuns, localRuns, pending = []) {
  const byUrl = new Map(localRuns.filter(run => run.notionUrl).map(run => [pageKey(run.notionUrl), run]));
  const used = new Set();
  const merged = notionRuns.map(row => {
    const local = byUrl.get(pageKey(row.notionUrl));
    if (!local) return row;
    used.add(local);
    // This Mac saw the run end (its record has endedAt): its row is not live, even if Notion still says Running (7 Oct 2026: a search stopped
    // from outside could not close its row, and Activity showed it running with an empty log after a reload).
    return row.live && !local.endedAt ? {...row, id: local.id}
      : {...row, ...local, live: false, pageId: row.pageId, url: row.url, where: 'mac', result: noEnding(row, local) ? local.result : row.result};
  });
  const oldest = notionRuns.length ? Math.min(...notionRuns.map(row => row.id)) : 0;
  // A run that never got a Notion row (before Notion was connected, or its row write failed) is only here: always kept.
  // One that had a row is kept while it is inside Notion's window (6 Oct 2026: connecting Notion hid every earlier run).
  const missing = localRuns.filter(run => !used.has(run) && (!run.notionUrl || run.id >= oldest));
  // A job sent to GitHub is waiting until its row exists. The run URL is the sure match (the row's start can
  // sit outside the one-minute window). The time window covers the moment before the link is known.
  const sameRun = (job, row) => {
    const want = String(job.runUrl || job.url || '').replace(/\/job\/\d+$/, '');
    const got = String(row.url || '').replace(/\/job\/\d+$/, '');
    return (want && got && want === got) || (row.mode === job.mode && row.id >= job.id - 60000);
  };
  const waiting = pending.filter(job => !notionRuns.some(row => sameRun(job, row)));
  return {runs: [...merged, ...missing].filter(run => !run.live).sort((a, b) => b.id - a.id),
    live: merged.find(run => run.live) || waiting[0] || null, waiting};
}

// A finished run as a macOS / Windows notification, wherever it ran; null when there's nothing to say
// (a Gmail check that recorded nothing, a Telegram button's small action).
const NAMES = {search: 'Find jobs', mail: 'Gmail check', insight: 'Insight', interviewInsight: 'Interview insights', weekly: 'Search analysis', kits: 'Apply readiness on the top matches', today: "Today's list",
  scout: 'More employers', prepare: 'Application preparation', interview: 'Interview review', add: 'Logged activity', rejection: 'Rejection review',
  prep: 'Interview prep kit', import: 'Add a job', tailor: 'Tailor CV + cover letter'};
// A notification is the news of one run, so a click opens that run's result (Recent activity, the run selected); renderer/targets.js says how.
// A Re-score's own news (it is a search-kind row, but not a Find jobs press: no "no jobs added"): how many scores it updated.
function rescoreNotice(run, locale) {
  const text = (key, variables, canonical) => completionWords(locale, key, variables, canonical);
  const suffix = run.where === 'github' ? text('where', {}, ' (on GitHub)') : '';
  const name = text('rescore', {}, 'Re-score');
  if (run.ok === false || run.off) return {title: text('failed', {name, where: suffix}, `Re-score had problems${suffix}`), body: text('failedBody', {}, 'Open to see what happened.')};
  const warned = runWarned(run);
  return {title: text(warned ? 'warned' : 'done', {name, where: suffix}, `Re-score ${warned ? 'finished with warnings' : 'done'}${suffix}`),
    body: text('scores', {count: run.scored ?? 0}, `${run.scored ?? 0} score${run.scored === 1 ? '' : 's'} updated.`) + (warned ? warnedWords(run, locale) : '')};
}
/** Present a completed run; omitted locale preserves canonical callers, explicit saved locale localizes only authored framing. */
export function notice(run, locale) {
  if (run.rescoreJob) return null;   // one job re-scored on the person's press: the window says its new score (renderer/pages/rescore-run.js rescoreJob)
  if (run.scoreQueue) return null;   // the scoring queue after a Find jobs run (lib/pipeline-tasks.js scoreQueue): the scores land in the list, the run itself already said it ended
  if (run.tally) return {...scheduledWords(run.tally, locale), target: scheduledTarget(run.tally)};   // a scheduled Apply run (lib/scheduled-report.js): its words say it all, and a click opens where the person acts
  if (run.skipped) return {title: skippedName(run, locale), body: run.skipped, ...(run.id == null ? {} : {target: {run: run.id}})};
  const said = run.rescore ? rescoreNotice(run, locale) : noticeText(run, locale);
  if (said && run.kind === 'mail' && run.updateJob && run.ok !== false) return {...said, target: {view: 'jobs', job: run.updateJob}};   // one update: its job (A197)
  return said && (run.id == null ? said : {...said, target: {run: run.id}});   // no id, nothing to open
}
// A skipped run's title is the task's own name, never "done": its body is the engine's sentence (src/trial.py).
const skippedName = (run, locale) => !run.kind || run.kind === 'search'
  ? completionWords(locale, run.trigger === 'schedule' ? 'scheduled' : 'kind_search', {}, run.trigger === 'schedule' ? 'Scheduled job search' : 'Find jobs')
  : completionWords(locale, `kind_${run.kind}`, {}, NAMES[run.kind] || 'Find jobs');
// Why (7 Nov 2026, #3108): a time-limited search keeps its partial verdict in every language; this helper formats authored copy separately from the run record and its raw result.
// A search that did not finish is never "done" with "No jobs added"; it says it ended at the time limit.
function searchNotice(run, {where, verdict, look}, locale) {
  const text = (key, variables, canonical) => completionWords(locale, key, variables, canonical);
  const name = text(run.trigger === 'schedule' ? 'scheduled' : 'kind_search', {}, run.trigger === 'schedule' ? 'Scheduled job search' : 'Find jobs');
  const sites = partialSites(run.log);   // a search that read no employer site says so, and what to press (owner, 15 Dec 2026: "Plain cause + Find jobs")
  if (partialSearch(run) && readNone(sites)) return {title: text('noSiteTitle', {name, where}, `${name} read no site${where}`),
    body: text('noSiteBody', {total: Number(sites.total).toLocaleString(locale || 'en')}, `It ran out of time before it could read any of the ${sites.total} employer sites. Press Find jobs to try now.`)};
  if (partialSearch(run)) return {title: text('limitTitle', {name, where}, `${name} ended at the time limit${where}`), body: partialNoticeBody(run, locale)};
  const fresh = run.new;
  return {title: text(runWarned(run) ? 'warned' : 'done', {name, where}, `${name} ${verdict}${where}`),
    body: (fresh ? text('added', {count: fresh}, `${fresh} job${fresh === 1 ? '' : 's'} added to your list.`) : text('noAdded', {}, 'No jobs added this time.')) + look};   // one number, the run's own record (owner, 24 Oct 2026)
}
function partialNoticeBody(run, locale) {
  return partialWords(run, run.new, locale === undefined ? undefined : completionGuide(locale)) + '.'
    + completionWords(locale, 'look', {}, ' Open to see what it said.');
}
const retryTime = (run, locale = 'en') => new Intl.DateTimeFormat(locale, {hour: '2-digit', minute: '2-digit'}).format(new Date(run.retryAt));
function noticeText(run, locale) {
  if (!NAMES[run.kind] && run.kind) return null;
  const text = (key, variables, canonical) => completionWords(locale, key, variables, canonical);
  const where = run.where === 'github' ? text('where', {}, ' (on GitHub)') : '';
  const name = text(`kind_${run.kind || 'search'}`, {}, NAMES[run.kind] || 'Find jobs');
  if (run.ok === false && run.retryAt) return {title: text('busyRetry', {name}, `${name} is waiting for the AI`), body: text('busyRetryBody', {time: retryTime(run, locale)}, `It tries again by itself at ${retryTime(run, locale)}.`)};
  if (run.ok === false || run.off) return {title: text('failed', {name, where}, `${name} had problems${where}`), body: text('failedBody', {}, 'Open to see what happened.')};
  if (run.kind === 'mail') {
    const count = run.updates?.length ?? Number(/(\d+) update/.exec(run.result || run.summary || '')?.[1] || 0);
    if (!count) return null;
    return {title: text('updates', {count, where}, `Gmail: ${count} application update${count === 1 ? '' : 's'}${where}`),
      body: run.updates?.length ? run.updates.slice(0, 3).join('\n') : run.result};
  }
  // A warning remains a warning in both the activity record and its user-facing notice.
  const verdict = runWarned(run) ? 'finished with warnings' : 'done';
  const look = runWarned(run) ? warnedWords(run, locale) : '';
  if (!run.kind || run.kind === 'search') return searchNotice(run, {where, verdict, look}, locale);
  const body = String(run.result || run.summary || run.message || text('fallback', {}, 'Done.')).split('\n')[0].slice(0, 180);
  return {title: text(runWarned(run) ? 'warned' : 'done', {name, where}, `${name} ${verdict}${where}`),
    body: look ? asSentence(body) + look : body};
}
export {KIND as RUN_KINDS};   // every app task kind must be here, or its runs never get a Notion row (test/unit/main/run-kinds.test.js)
