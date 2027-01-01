// Owns: the one-shot engine commands the app awaits for an answer: job list, calendar, import/add/lead, posting, Focus, interview prep,
// reassign, feedback, unapply/not-submitted, outcomes, delete, set status. None is queued; each is a run() plus parsing the last line.
// Guarded by: test/unit/main/lead-confirm.test.js, test/app.test.js, test/unit/main/app-scenarios.test.js, test/unit/main/notion-trying.test.js.
// Split out of pipeline.js (a pure move); pipeline.js re-exports everything.
import {copyMessage, copyFields} from '../i18n/display-copy.js';
import {answerChainsFor} from './answer-chain.js';
import {markOwed, settledSend} from './owed-sends.js';
import {markCancelled, markFinished, markFormOnly, markNotSent} from './job-flags.js';
import {jobFrom, jobFromResult} from './job-line.js';
import {log as appLog} from './log.js';
import {OUTDATED_LINE} from '../renderer/errors.js';   // the one restart line, the same on both sides

import {dailyArgs, deliveryReady, triggerEnv} from './pipeline-args.js';
import {saidLine} from './pipeline-lines.js';
import {run} from './pipeline-run.js';
import {theirs} from './person-changes.js';
const engineRun = run;   // the default of the shared reads below (a test passes its own)
import {afterWrite, sharedRead} from './shared-read.js';
import * as viewCache from './view-cache.js';

// Fallback provenance stays private while command results feed diagnostics; only the deliberate Focus/Jobs reply opts in.
const focusCopies = new WeakMap();
function focusFallback(value, field, key) {
  focusCopies.set(value, {[field]: copyMessage(`focusCards.${key}`, value[field])});
  return value;
}
/** Clone only known authored fallbacks into the intentional Focus/Jobs UI reply; raw provider/engine results remain unchanged. */
export function focusDisplayReply(value) {
  const fields = focusCopies.get(value);
  return fields ? copyFields(value, fields) : value;
}

// limit: how many of the best rows to send (the list's "Show more" raises it); the counts cover every row (src/desktop.py jobs).
// One read at a time per limit, for every caller (17 Oct 2026: a card asked for the list on every activity event, each read took ~60 s on a slow Notion day and 187 Python runs piled up): a second ask joins the running one.
export const jobs = sharedRead('engine jobs', async (storage, limit = 200, run = engineRun) => {
  // Why (2 Nov 2026, owner): an engine newer than this app refuses the run (src/paths.py OUTDATED_APP); the list says "Restart it", never a wrong or an empty list.
  let outdated = false;
  const readAt = new Date().toISOString();   // before the read: a list is as old as its first question to the store, not its answer (lib/shown-list.js)
  const {code, stdout} = await run(storage, ['src.desktop', 'jobs', '--limit', String(limit)], line => { if (/was updated while it was open/.test(line)) outdated = true; });
  if (code !== 0) throw new Error(outdated ? OUTDATED_LINE : 'Could not read the job list');
  return markOwed(storage, viewCache.withHeldWrites(storage, markFormOnly(storage, markCancelled(storage, markNotSent(storage, markFinished(storage, {...JSON.parse(stdout.trim().split('\n').pop()), readAt}))))));   // Why (#2758; 13, 21 and 23 Dec 2026): a confirmed Send still to be saved, the app's own recent writes, the person's "It was not sent" and cancels, the questions only a form takes, and when the store was asked, for every caller of the list (view-cache.js, job-flags.js)
}, {keyOf: (storage, limit) => limit ?? 200});

// The Calendar's jobs: Applications rows only (src/desktop.py calendar), a fraction of the full list's read.
export const calendarJobs = sharedRead('engine calendar', async (storage, run = engineRun) => {
  const {code, stdout} = await run(storage, ['src.desktop', 'calendar']);
  if (code !== 0) throw new Error('Could not read the calendar');
  return JSON.parse(stdout.trim().split('\n').pop());
});

// What an add said to the person: its last own line. A failed run's only answer is its ⚠️ sentence; any other line it left is a step, not a reason.
function answerOf(code, stdout) {
  const said = saidLine(stdout), warned = said.startsWith('⚠️');
  return {ok: code === 0 && !warned, text: (code === 0 || warned ? said : '') || 'Could not add it. Try again in a few minutes.'};
}
// A job applied to elsewhere: Applications row (Applied, with the date), the event, the frozen record, a Gmail
// check, and the job in the Jobs list as Applied. Waits for it, so the list can refresh; returns its one line.
// details: {title, company, text, origin} (origin: 'inbound' when a recruiter or company wrote first) for pages that aren't read (LinkedIn…); the AI stages then score it like a found job.
// A job the search has not found: one link, then the same read, facts, fit score and Job Matches row a found
// job gets. It stays New. It is not marked Applied.
// state 'unscored': it is in the list, the AI did not answer; reason (when not ok): why it was refused, the key the window words (renderer/pages/add-result.js).
export async function importJob(storage, url, onLine = () => {}) {
  const {code, stdout, result} = await run(storage, dailyArgs(storage, {mode: 'import', job: url}), onLine);
  const {ok, text} = answerOf(code, stdout), added = result?.added || {};
  // A job listed without a score has no store row yet: its link alone opens it in the list.
  const job = jobFromResult(result) || jobFrom(stdout.split('\n')) || (added.url ? {jobUrl: added.url, title: added.title || ''} : null);
  return {ok, text, state: ok ? added.state || '' : 'refused', reason: ok ? '' : added.reason || 'failed', ...(result?.ai ? {ai: result.ai} : {}), job: ok ? job : null};
}

export async function addApplied(storage, url, when = '', onLine = () => {}, details = {}) {
  const inputs = {mode: 'add', job: url, note: when, jobTitle: details.title, jobCompany: details.company, jobText: details.text, origin: details.origin};
  // Why (1 Nov 2026, #2909): --from-app is how the engine knows the caller is the app (Source "Jobadabra app"), as the two log paths below pass it.
  const {code, stdout, result} = await run(storage, [...dailyArgs(storage, inputs), '--from-app'], onLine);
  const {ok, text} = answerOf(code, stdout);
  return {ok, text, job: ok ? (jobFromResult(result) || jobFrom(stdout.split('\n'))) : null};
}

// A pasted message or screenshot (LinkedIn, Gmail, WhatsApp): Claude finds the job it's about and updates it in Notion,
// or adds it (src/ai/inbox.py), like /add <message> or a screenshot sent to the bot. file: the screenshot's path;
// target: '' (Claude decides), 'new', or a job URL.
// The confirmation step's answers as the engine's flags (src/daily.py add mode). company/agency '' = not named.
export function confirmedArgs(confirmed = {}) {
  const c = confirmed || {};
  const flag = (name, value) => (value ? [name, String(value)] : []);
  return [...flag('--kind', c.kind), ...flag('--channel', c.channel), ...flag('--channel-other', c.other),
    ...flag('--started', c.started), ...flag('--interview-at', c.interview), ...flag('--last-at', c.lastAt),
    ...(typeof c.company === 'string' ? ['--company', c.company] : []), ...(typeof c.agency === 'string' ? ['--agency', c.agency] : []),
    ...(typeof c.firstContact === 'boolean' ? ['--first-contact', c.firstContact ? 'yes' : 'no'] : []),
    ...(typeof c.agreed === 'boolean' ? ['--agreed', c.agreed ? 'yes' : 'no'] : []), ...flag('--origin', c.origin)];
}
// Two steps, so nothing reaches Notion before you confirmed where the conversation is from and when it started:
// proposeLead reads it (the one AI call) and says what it would log; addLead with {reading, confirmed} writes it.
// With reading (an earlier proposal's JSON file): the same reading proposed again for the job you picked (target), no AI.
export async function proposeLead(storage, text, onLine = () => {}, {file = '', target = '', reading = ''} = {}) {
  const {code, stdout} = await run(storage, [...dailyArgs(storage, {mode: 'add', note: text, file, target}), '--from-app', '--propose',
    ...(reading ? ['--reading', reading] : [])], onLine);
  const line = stdout.trim().split('\n').filter(Boolean).pop() || '';
  try { const proposal = JSON.parse(line); if (proposal.ok) return proposal; } catch {}
  const said = saidLine(stdout);
  return {ok: false, text: code !== 0 && said.startsWith('⚠️') ? said : 'Could not read it. Try again in a few minutes.'};
}
// reading: the path of proposeLead's result, saved as JSON; confirmed: what you confirmed (renderer/lead-confirm.js),
// including whether you agreed to talk to the recruiter (asked only when the conversation doesn't show it).
export async function addLead(storage, text, onLine = () => {}, {file = '', target = '', reading = '', confirmed = null} = {}) {
  const extra = ['--from-app', ...(reading ? ['--reading', reading, ...confirmedArgs(confirmed)] : [])];
  const {code, stdout} = await run(storage, [...dailyArgs(storage, {mode: 'add', note: text, file, target}), ...extra], onLine);
  const {ok, text: said} = answerOf(code, stdout);
  // The job it created or updated, for the Log box's links to it (Open job in Notion, Show in Jobs).
  return {ok, text: said, job: ok ? jobFrom(stdout.split('\n')) : null};
}

// One job's posting (title, company, description), for tailoring the CV to it.
export async function posting(storage, code) {
  const {code: exit, stdout} = await run(storage, ['src.desktop', 'posting', code]);
  if (exit !== 0) throw new Error('Could not read the job posting');
  return JSON.parse(stdout.trim().split('\n').pop());
}

// Why a rejected application was turned down (src/ai/rejection.py, Claude Sonnet 5): verdict + lesson on its
// Applications row and page. The last output line is the one-line summary.
export async function reviewRejection(storage, url, onLine = () => {}) {
  const {code, stdout} = await run(storage, ['src.ai.rejection', '--job', url], onLine, {JOBADABRA_TRIGGER: 'Mac (you)'});
  const lines = stdout.trim().split('\n').filter(Boolean);
  const summary = lines.find(line => line.includes('Why rejected')) || '';
  const text = summary || saidLine(lines);
  return text ? {ok: code === 0 && !!summary, text}
    : focusFallback({ok: false, text: 'The review failed (see the activity log)'}, 'text', 'mainReviewFailed');
}

// Focus (src/focus.py, no AI): what to do next, from Notion.
export async function focus(storage) {
  const {code, stdout} = await run(storage, ['src.focus']);  // the target comes from ⚙️ Search settings
  try { return {ok: code === 0, focus: JSON.parse(stdout.trim().split('\n').pop())}; }
  catch { return focusFallback({ok: false, error: 'Could not read your Notion (see the activity log).'}, 'error', 'mainFocusReadFailed'); }
}
// what: 'replied' (you answered them), 'followed_up' (Focus → Follow up: your nudge, which re-arms it),
// or 'details_skipped' (you don't know the employer yet: the card stays gone after a refresh).
export async function focusDone(storage, pageId, what = 'replied') {
  const which = {followed_up: 'followed_up', details_skipped: 'details_skipped'}[what] || 'replied';
  const {code} = await run(storage, ['src.focus', 'done', pageId, which]);
  appLog('focus', `marked ${which}`, {page_id: pageId, ok: code === 0});
  return {ok: code === 0};
}
// What you resolved from Focus, newest first (Notion: 📈 Application Events from the app, 💡 Insights you rated).
export async function focusHistory(storage) {
  const {code, stdout} = await run(storage, ['src.focus', 'history']);
  try { return {...JSON.parse(stdout.trim().split('\n').pop()), ok: code === 0}; }
  catch { return focusFallback({ok: false, error: 'Your history could not be read. Try again.', items: []}, 'error', 'mainHistoryReadFailed'); }
}
const lastJson = (stdout, fallback) => { try { return JSON.parse(stdout.trim().split('\n').pop()); } catch { return fallback; } };
// Interview prep kit (src/ai/prep.py): built on the job's Notion page; needs_description when the role is unknown.
export async function interviewPrep(storage, pageId, onLine = () => {}) {
  const {stdout} = await run(storage, ['src.ai.prep', 'build', pageId], onLine, triggerEnv('you'));
  return lastJson(stdout, {ok: false, text: 'The prep kit could not be built. Try again.'});
}
export async function describeJob(storage, pageId, text = '', url = '') {
  const {stdout} = await run(storage, ['src.ai.prep', 'describe', pageId, ...(text ? ['--text', text] : []), ...(url ? ['--url', url] : [])]);
  return lastJson(stdout, {ok: false, text: 'The description could not be saved. Try again.'});
}
// An email the Gmail check wasn't sure where to place: move it to a job ("new", "none" or a job URL).
export async function reassignEmail(storage, eventId, target) {
  const {stdout} = await run(storage, ['src.ai.reassign', 'move', eventId, target]);
  return lastJson(stdout, {ok: false, text: 'The email could not be moved. Try again.'});   // any store (src/ai/reassign.py)
}
// Focus → "Did the interview happen?" (src/ai/interviews.py held | moved | cancelled, no AI).
export async function interviewHappened(storage, pageId, answer, {notes = '', at = ''} = {}) {
  if (!['held', 'moved', 'cancelled'].includes(answer)) return {ok: false, error: 'Unknown answer'};
  const args = ['src.ai.interviews', answer, pageId, ...(answer === 'held' && notes ? [`--notes=${notes}`] : []),
    ...(answer === 'moved' ? [`--at=${at}`] : [])];
  const {code, stdout} = await run(storage, args);
  const result = lastJson(stdout, {ok: false, error: 'The interview could not be updated. Try again.'});
  return {...result, ok: code === 0 && !!result.ok};
}
export async function feedbackAction(storage, pageId, action, text = '') {
  const {code, stdout} = await run(storage, ['src.feedback', pageId, action, ...(text ? ['--text', text] : [])]);
  try { const result = JSON.parse(stdout.trim().split('\n').pop()); return {...result, ok: code === 0 && result.ok}; }
  catch { return {ok: false, error: 'Feedback could not be saved. Try again.'}; }
}
// The reminder text (empty when nothing is worth interrupting for); send: also to Telegram.
export async function focusReminder(storage, send = false) {
  const {code, stdout} = await run(storage, ['src.focus', 'remind', ...(send && deliveryReady(storage) ? ['--send'] : [])]);
  try { return code === 0 ? JSON.parse(stdout.trim().split('\n').pop()).text || '' : ''; } catch { return ''; }
}

// The stage writes below are afterWrite: a job-list read asked after one must not join a read that began before it (shared-read.js), whoever
// asked (a session's Cancel, a row's menu, the extension's submit report). test/unit/renderer/job-writes.test.js finds every one by its engine command.
// A command that writes a job's stage says when it is the person's own (`by: 'you'`), so that their later choice wins over a run's. Guard: test/guards/rules/stage-writes-say-who.test.js.
const mine = by => (by === 'you' ? ['--person'] : []);
// A session ended without a submission: the job goes back from Applying to Kit ready (in Notion first).
// Why (#2758, 1 Nov 2026): Notion lists a write late, so a new stage the engine's own answer states is held in the Jobs reads (view-cache.js withHeldWrites), as setStatus's is; one the person made is also noted (`by`, lib/person-changes.js).
export const unapply = afterWrite(async (storage, url, {by} = {}) => {
  const {stdout} = await run(storage, ['src.desktop', 'unapply', url, ...mine(by)]);
  const result = JSON.parse(stdout.trim().split('\n').pop() || '{"ok":false}');
  if (result.ok && result.notion === 'updated') viewCache.statusChanged(storage, url, 'saved', 'Kit ready');
  if (result.ok) settledSend(storage, url);   // the person took it back: an owed Send of it is not written later
  return theirs(storage, url, by, result, result.notion === 'updated' ? {stage: 'Kit ready', status: 'saved'} : {});
});
// The owner says an Applied was wrong (the extension inferred a submission that never happened): the engine puts the
// stage back to Applying and trashes the false 📈 Applied event. Only a bare Applied is undone (src/desktop.py).
export const notSubmitted = afterWrite(async (storage, url, {by} = {}) => {
  const {stdout} = await run(storage, ['src.desktop', 'not-submitted', url, ...mine(by)]);
  const result = JSON.parse(stdout.trim().split('\n').pop() || '{"ok":false}');
  if (result.ok) settledSend(storage, url);   // the person's word: it was not sent
  if (result.ok && result.notion === 'updated') viewCache.statusChanged(storage, url, 'applied', 'Applying');
  return theirs(storage, url, by, result, result.notion === 'updated' ? {stage: 'Applying', status: 'applied'} : {});
});
// The user said how an application went (desktop/lib/outcomes.js): the same stage event the Gmail check writes, in Notion.
export const markOutcome = afterWrite(async (storage, url, stage, {by} = {}) => {
  const {code, stdout} = await run(storage, ['src.notion.ledger', 'event', url, stage, '--note', 'Marked in Jobadabra', '--source', 'CLI', ...mine(by)]);
  return code === 0 ? theirs(storage, url, by, {ok: true, stage}, {stage}) : {ok: false, error: saidLine(stdout) || 'It was not saved. Try again.'};
});
// A dismissed job deleted (src/desktop.py delete_job): its Notion pages to the trash, the local copy a marker.
export const deleteJob = afterWrite(async (storage, url) => {
  const {stdout} = await run(storage, ['src.desktop', 'delete', url]);
  let result; try { result = JSON.parse(stdout.trim().split('\n').pop() || '{}'); } catch { return {ok: false, error: 'The app could not read the answer.'}; }
  if (result.ok) answerChainsFor(storage).forget(url);
  if (result.ok) settledSend(storage, url);
  if (result.ok) viewCache.jobDeleted(storage, url);   // out of the saved list, and held out of the reads while Notion lists it late
  return result;
});
// Settings → Clear my job list (src/clear_jobs.py): `dryRun` only counts; the person's own dismissals are always kept.
export const clearJobs = afterWrite(async (storage, {dryRun = false} = {}) => {
  const {stdout} = await run(storage, ['src.desktop', 'clear-jobs', ...(dryRun ? ['--dry-run'] : [])]);
  try { const result = JSON.parse(stdout.trim().split('\n').pop() || '{}'); if (result.ok && !dryRun) answerChainsFor(storage).forgetAll(); return result; } catch { return {ok: false, error: 'The app could not read the answer.'}; }
});
// `on`: the day an Applied was sent, when the person said it (Applying's "If yes, when?"); else the store stamps today.
export const setStatus = afterWrite(async (storage, url, status, {on, by} = {}) => {
  const {stdout} = await run(storage, ['src.desktop', 'status', url, status, ...(on ? ['--on', on] : []), ...mine(by)]);
  const result = JSON.parse(stdout.trim().split('\n').pop() || '{}');
  if (result.ok && status === 'dismissed') answerChainsFor(storage).forget(url);
  if (result.ok) viewCache.statusChanged(storage, url, status, result.stage);   // whoever asked: the row's menu, a session's Skip or Close, the extension's report
  if (result.ok && typeof result.was === 'string') dismissedFrom.set(url, result.was);
  return theirs(storage, url, by, result, {status, stage: result.stage});
});
const dismissedFrom = new Map();   // job url -> the stage its dismissal replaced, as the engine said it, for Undo; kept while the app runs (its toast lasts seconds)
/** Undo of a dismissal (owner, 21 Dec 2026, on Dismiss job: "Yes, add Undo (Recommended)"): the job's earlier stage again. The stage comes from the dismissal itself, never from the window; it starts nothing. */
export const undoDismiss = afterWrite(async (storage, url, {by} = {}) => {
  if (!dismissedFrom.has(url)) return {ok: false, error: 'There is nothing to undo for this job.'};
  const {stdout} = await run(storage, ['src.desktop', 'undo-dismiss', url, '--to', dismissedFrom.get(url), ...mine(by)]);
  const result = JSON.parse(stdout.trim().split('\n').pop() || '{"ok":false}');
  if (result.ok) { dismissedFrom.delete(url); viewCache.statusChanged(storage, url, result.status, result.stage); }
  return theirs(storage, url, by, result, {status: result.status, stage: result.stage});
});
/** A save taken back on the person's iPhone (lib/phone-presses.js). -> {ok} or {ok: false, kept: true}: something is prepared or started, so the job stays saved. */
export const unsave = afterWrite(async (storage, url, {by} = {}) => {
  const {stdout} = await run(storage, ['src.desktop', 'unsave', url, ...mine(by)]);
  const result = JSON.parse(stdout.trim().split('\n').pop() || '{"ok":false}');
  if (result.ok) viewCache.statusChanged(storage, url, result.status, result.stage);
  return theirs(storage, url, by, result, {status: result.status, stage: result.stage});
});
// A posting its own page called closed while its application was open (lib/unreached-forms.js): the stage Closed, the store's word for a gone posting
// (apply-readiness.js), only over Saved, Kit ready or Applying: a real application stage (Applied, an interview…) is never replaced. call: the store's engine call
// (lib/store/engine.js call), passed in: imported here it closes an import cycle. -> {ok, stage}.
const CLOSABLE = ['', 'Saved', 'Kit ready', 'Applying'];
export const closePosting = afterWrite(async (storage, url, call) => {
  const record = await call(storage, 'applications', 'get', {url});
  if (!record?.id || !CLOSABLE.includes(record.stage || '')) return {ok: true, stage: record?.stage || ''};
  await call(storage, 'applications', 'update', {app_id: record.id, fields: {stage: 'Closed'}});
  viewCache.statusChanged(storage, url, 'dismissed', 'Closed');
  return {ok: true, stage: 'Closed'};
});
