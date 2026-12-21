// Which applications a schedule started (lib/scheduled-apply.js), so each one stays quiet: its run says it once, in one report (lib/scheduled-report.js).
// Invariants: an application the person started is never in here, so its own messages always go out; one the person took to their own browser is theirs again; kept in `settings.scheduledReport`
// ({runs, items, last}), so a restart neither forgets a run nor lets its forms speak one by one. Guard: test/unit/main/scheduled-report.test.js.
import * as terminals from './terminals.js';

const KEEP_ITEMS = 60;   // a day holds at most 12 (two rows, two times, 3 jobs)

/** The record: `runs` not reported yet ([{id, kind, slot, starting, waits}]; `waits`: jobs our servers left out, their CV or letter was not made yet; `slot`: both rows were due together, so they are one report), `items` ([{run, kind, id, url, code, sent, server}]; `server`: our servers did it), `last` (what the last report said, lib/scheduled-report.js). */
export const bookOf = storage => ({runs: [], items: [], last: [], ...storage.settings()?.scheduledReport});
/** Writes some of the record's parts, the others as they are. */
export const writeBook = (storage, patch) => { storage.saveSettings({scheduledReport: {...bookOf(storage), ...patch}}); };

/** A run is about to start `jobs`: from here they are quiet, before any session exists. A run of the same kind still going joins this one, so it is not reported on its own. -> the run's id. */
export function expect(storage, kind, jobs, now = Date.now(), slot = null) {
  const {runs, items} = bookOf(storage), earlier = new Set(runs.filter(run => run.kind === kind).map(run => run.id)), id = Math.max(now, ...runs.map(run => run.id + 1));
  const mine = jobs.map(job => ({run: id, kind, id: '', url: job.url, code: job.code || '', sent: false}));
  writeBook(storage, {runs: [...runs.filter(run => run.kind !== kind), {id, kind, ...(slot ? {slot} : {}), starting: true}],
    items: [...items.map(item => (earlier.has(item.run) ? {...item, run: id} : item)), ...mine].slice(-KEEP_ITEMS)});
  return id;
}

/** The batch answered: the jobs it started keep their session's id, the others leave. `server`: our servers did these (lib/cloud-runs.js); kept here because an application sent leaves the list before its run is reported. */
export function began(storage, runId, urls, sessions = terminals, {server = false, waits = 0} = {}) {
  const {runs, items} = bookOf(storage), started = new Set(urls);
  const idOf = item => (started.has(item.url) ? sessions.byUrl(item.url)?.id || '' : '');
  writeBook(storage, {runs: runs.map(({starting, ...run}) => (run.id === runId ? {...run, ...(waits ? {waits} : {})} : starting ? {...run, starting} : run)),
    items: items.map(item => (item.run === runId && !item.id ? {...item, id: idOf(item), ...(server ? {server} : {})} : item)).filter(item => item.run !== runId || item.id)});
}

// The item of a session: by its id, or by its address while its batch is still starting (the id is known only when the batch answers).
function itemOf(storage, session, sessions) {
  const {runs, items} = bookOf(storage), url = sessions.record(session)?.url;
  return items.find(item => item.id === session) || items.find(item => !item.id && item.url === url && runs.some(run => run.id === item.run && run.starting));
}

/** Which schedule started this application: 'apply' (Apply for me), 'ready' (Ready to send) or '' for one the person started. */
export const scheduledKind = (storage, session, sessions = terminals) => (session && itemOf(storage, session, sessions)?.kind) || '';

/** Whether a schedule started this application and the person has not taken it to their own browser. */
export const isScheduled = (storage, session, sessions = terminals) => !!session && !!itemOf(storage, session, sessions) && sessions.record(session)?.background?.reason !== 'opened_in_browser';   // words-ok: our own hand-off reason id

/** The site confirmed a press the app itself made (the controller's receipt, through lib/applied-message.js): the only thing the report counts as sent. */
export function noteSent(storage, session, sessions = terminals) {
  const item = itemOf(storage, session, sessions);
  if (item) writeBook(storage, {items: bookOf(storage).items.map(each => (each.run === item.run && each.url === item.url ? {...each, id: session, sent: true} : each))});
}

// "Marked Applied" names the job, not the session (lib/server-env.js markApplied): quiet only for one Apply for me sent or is sending, never for a form the person submitted.
const sentJob = (storage, job) => { const {runs, items} = bookOf(storage); return items.some(item => item.kind === 'apply' && [item.url, item.code].includes(job) && (item.sent || runs.some(run => run.id === item.run))); };

/** The app's notifier for what happens in a form (lib/server-hooks.js): the same one, silent about an application a schedule started. */
export const quietNotifier = (storage, notify) => (title, body, target, ...rest) => {
  if (isScheduled(storage, target?.session) || (target?.job && sentJob(storage, target.job))) return undefined;
  return notify(title, body, target, ...rest);
};
