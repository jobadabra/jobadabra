// Apply readiness: the ONE step that gets a job ready to apply (spec docs/superpowers/specs/2026-11-07-apply-readiness-design.md, R1 of 3).
// Invariants: this file is the only owner of a job's readiness (its kit and its form check); the check is kept on the job's Applications record through the
// store layer (engine `applications update`), so the default store keeps it on this Mac and Notion only holds it when the person chose Notion; a stored check is
// valid while the posting is open (same posting date) and is read again only when the posting changed or a fill found a different form; an unreadable read (but a posting that is gone) and a
// simple form whose questions were never matched are never stored (not judged = not read on a guess); the latter waits with its questions in lib/pending-match.js and is matched again by the app.
// Why (7 Nov 2026, owner: "we should combine all of these 3 steps into one. One step does all 3 of them" · "I think it stays stable for the whole period of the job posting being active" · "the store" decides where it is kept).
import * as engine from './store/engine.js';
import {KEEP_MS as WAIT_MS, createPendingMatch} from './pending-match.js';
import {compareReads, matchReads} from './triage-match.js';
import {askedOf, needsMatch, readsQuestions} from '../renderer/apply-triage-mode.js';
import {postingGone} from '../renderer/open-to-apply.js';

// 2 (13 Dec 2026): a form's menus, Yes/No pairs and options are in its questions; a version 1 check of a form never saw them.
export const VERSION = 2;
const CLOSED = 'Closed';   // the store's word for a posting that is gone, as an application's stage and as a match's status (src/desktop_jobs.py GONE)
const NOT_SENT = ['Saved', 'Kit ready'], AT_ONCE = 50;   // compared again after a saved answer: jobs still to be sent, the newest checks, as many as one check's match takes
/** Notion's text column holds 2000 characters: a stored check stays under this (the questions go first, then the match's names). */
export const MAX_CHARS = 1800;
const CORE = ['eligible', 'captcha', 'login', 'accountCreation', 'allFactsSaved', 'simple', 'why', 'unreadable'];   // words-ok: the field names of our own read (lib/triage-reader.js), not page words

// Why (13 Dec 2026): a posting that is gone (404, 410, or a page the AI calls closed) was not kept, so every check and scheduled run opened it again.
/** A read worth keeping: a posting that is gone; else not unreadable, and a simple form either has no question to match or has its match with every question judged (a form the AI never judged is "answers not checked", never stored as done). Pure. */
export const storable = read => postingGone(read) || !!read && read.unreadable !== true && !(readsQuestions(read) && read.questions?.length && (!read.match || read.match.unjudged !== 0));

/** The compact JSON kept on the record, or '' when it cannot fit (then nothing is stored). Pure. */
export function pack(read, {posted = '', now = new Date()} = {}) {
  const core = Object.fromEntries(CORE.filter(key => read[key] !== undefined).map(key => [key, read[key]]));
  const make = extra => JSON.stringify({v: VERSION, at: now.toISOString(), posted: String(posted || ''), read: {...core, ...extra}});
  const match = read.match ? {unjudged: read.match.unjudged || 0, unnamed: read.match.unnamed || 0, missing: (read.match.missing || [])} : undefined;
  for (const extra of [{questions: read.questions, picks: read.picks, match}, {match}, {match: match && {...match, missing: match.missing.slice(0, 5).map(item => ({...item, label: String(item.label).slice(0, 60)}))}}, {}]) {
    const text = make(Object.fromEntries(Object.entries(extra).filter(([, value]) => value !== undefined)));
    if (text.length <= MAX_CHARS && (extra.match || !read.match)) return text;
  }
  return '';
}

// The same answer? By content: the stored match has its keys in another order (pack), so comparing the texts found a change every time and wrote the store for nothing.
const sameMatch = (a, b) => JSON.stringify([a.missing, a.unjudged || 0, a.unnamed || 0]) === JSON.stringify([b.missing, b.unjudged || 0, b.unnamed || 0]);

/** The stored text back to {at, posted, read}, or null when it is empty or not ours. Pure. */
export function unpack(text) {
  try {
    const found = JSON.parse(String(text || ''));
    if (!found?.read || typeof found.read !== 'object') return null;
    // Why (13 Dec 2026): a version 1 check of a form promised "can be applied automatically" without its menus, so it is checked again; its other answers (an account, a check, no form) still hold.
    return found.v === VERSION || (found.v === 1 && !readsQuestions(found.read)) ? {at: String(found.at || ''), posted: String(found.posted || ''), read: found.read} : null;
  } catch { return null; }
}

/** Still the same posting the check was made for (its posting date). TODO(AI): a posting closed then reopened with the same date is not detected (7 Nov 2026). Pure. */
export const isFresh = (entry, job) => !!entry && entry.posted === String(job?.posted_at || '');

/**
 * A Jobs list row's stored check as a read ({...read, stored: true}), or null when it has none, it is not ours, or it was made for another posting. Takes the row ({apply_readiness, posted_at}). Pure.
 * Why (13 Nov 2026, owner: "Fix it in this PR"): the window kept its checks only in memory, so a restart put every checked row back to "Not checked" and hid "Account needed".
 */
export function rowCheck(job) {
  const entry = unpack(job?.apply_readiness);
  return isFresh(entry, job) ? {...entry.read, stored: true} : null;
}

/**
 * Builds the step. `prepareKit(code, name, {notices})` drafts a kit ({ok, error?}; `notices`: which of its notices show); `readForm(job)` reads the form in the hidden browser (the L1 read, null when nothing was read);
 * `cannotRead()` says why no form can be read now ('noBrowser' | 'busy') or '' (lib/background-apply-controller.js);
 * `underWay(job)`: whether an application of it is under way or sent (lib/under-way.js);
 * `match(asked)` is the one question match of a check; `call` is the store call (lib/store/engine.js); `onStep({url, step})` tells the window a step started ('drafting' before a kit draft); `onStored(url, read)` hears every check that was stored, also a form that waited and has its match now.
 */
export function createReadiness({storage, prepareKit, readForm, match = asked => matchReads(storage, asked), compare = asked => compareReads(storage, asked), call = engine.call, clock = () => new Date(), log = () => {}, onStep = () => {}, onStored = () => {}, cannotRead = () => '', underWay = async () => false}) {
  let cancels = 0;   // counts Stops, so a check that was drafting a kit can tell one arrived before it opens the browser
  let asking = 0, askedAt = 0;   // the person's own checks and drafts: at work now, and when the last one ended
  let matching = 0;   // matches at work: the app's own retry waits for them
  const atWork = new Map();   // url -> the last check of that job still under way
  const pending = createPendingMatch(storage, clock);   // the forms whose questions no match has judged yet
  const recordOf = url => call(storage, 'applications', 'get', {url}).catch(error => { log('apply', 'readiness: the record was not read', {error: String(error?.message || error).slice(0, 200)}); return null; });

  /**
   * The stored check of a job as a read (match included), or null when none, another posting's, or not ours. A form that needed the person's details is matched again from its stored questions
   * (verdicts are kept per question, so this is the saved details compared again, no browser and no new AI); without its questions it is read again.
   */
  async function storedCheck(job) {
    const entry = unpack((await recordOf(String(job?.url || '')))?.apply_readiness);
    if (!isFresh(entry, job)) return null;
    const {read} = entry;
    if (!read.match?.missing?.length) return read;
    if (!read.questions?.length) return null;
    const again = (await compare([askedOf(job.url, read)]).catch(() => ({})))?.[job.url];
    if (!again || again.unjudged !== 0) return read;
    const updated = {...read, match: again};
    if (!sameMatch(again, read.match)) await save(job, updated);
    return updated;
  }

  /** storedCheck, or the read that still waits for its match (its answers not compared yet). For what a person looks at and for a check's own read: a batch, a schedule or a server reads storedCheck, a finished check. */
  async function keptCheck(job) {
    const stored = await storedCheck(job), entry = stored ? null : pending.of(String(job?.url || ''));
    return stored || (entry && isFresh(entry, job) && clock().getTime() - entry.at < WAIT_MS ? entry.read : null);
  }

  // One match call; a failure is an empty answer. Each form it judged whole is stored and leaves the wait; the others are asked again later.
  async function matchForms(asked) {
    matching += 1;
    try {
      const found = (await match(asked).catch(() => ({}))) || {}, missed = [], done = [];
      for (const {url} of asked) {
        const entry = pending.of(url), read = entry && {...entry.read, match: found[url]};
        if (!entry) continue;
        if (!found[url] || !storable(read)) { missed.push(url); continue; }
        await save({url, posted_at: entry.posted}, read);
        pending.drop(url);
        done.push({url, read});
      }
      if (missed.length) pending.missed(missed);
      return {found, done};
    } finally { matching -= 1; }
  }

  /** The app's own next try for the forms that wait and are due: one match for all of them, no browser. Called every minute (lib/apply-handlers.js); does nothing while another match runs. Never throws. */
  async function retry() {
    const due = matching ? [] : pending.due();
    if (!due.length) return;
    const {done} = await matchForms(due.map(({url, read}) => askedOf(url, read)));
    log('apply', 'readiness: the kept questions were matched again', {forms: due.length, done: done.length});
  }

  /**
   * Compares every stored check that lacked something with what is saved now, in ONE go (no browser; the AI is asked only what the change can have settled, lib/triage-match.js compareReads), and stores those that changed; the window hears each (`onStored`). Called after a saved answer (lib/saved-answers.js).
   * Why (13 Dec 2026): only the job whose drawer was open was compared again, so the others still said "needs your answer" with the answer saved. -> how many changed.
   */
  async function compareAgain() {
    const rows = (await call(storage, 'applications', 'list', {stages: NOT_SENT}) || []).map(record => ({record, entry: unpack(record.apply_readiness)}))
      .filter(({record, entry}) => record.url && entry?.read.match?.missing?.length && entry.read.questions?.length)
      .sort((a, b) => b.entry.at.localeCompare(a.entry.at)).slice(0, AT_ONCE);
    if (!rows.length) return 0;
    const found = await compare(rows.map(({record, entry}) => askedOf(record.url, entry.read))) || {};
    let changed = 0;
    for (const {record, entry} of rows) {
      const again = found[record.url];
      if (!again || again.unjudged !== 0 || sameMatch(again, entry.read.match)) continue;
      if (await save({url: record.url, posted_at: entry.posted}, {...entry.read, match: again})) changed += 1;
    }
    return changed;
  }

  // Whether a check moves its job to Closed, the stage a batch gives it too (src/ai/apply_batch.py mark_closed). Why (13 Dec 2026, seen live): a posting the check found gone stayed among the best matches.
  // Only the site's own 404 or 410 does: a page the AI reads as closed may be read wrong, and that must not hide an open job. Never an application under way or sent; not known = under way.
  async function closes(job, read, record) {
    if (!postingGone(read) || !read.answered || (record?.stage && !NOT_SENT.includes(record.stage))) return false;
    return !(await underWay(job).catch(() => true));
  }

  async function save(job, read) {
    const text = pack(read, {posted: job.posted_at, now: clock()});
    const record = text ? await recordOf(job.url) : null;
    const unsaved = error => { log('apply', 'readiness: the check was not stored', {error: String(error?.message || error).slice(0, 200)}); return false; };
    const close = await closes(job, read, record);
    // No Applications row yet: the kit step makes it, the next check stores. A posting that is gone gets no kit, so its check waits in this Mac's list, and its match is closed when the site itself said so.
    if (!record?.id) {
      if (text && postingGone(read)) pending.keep(job, read);
      return close ? call(storage, 'matches', 'set_status', {url: job.url, status: CLOSED}).then(() => true, unsaved) : false;
    }
    const stage = close ? {stage: CLOSED} : {};
    const stored = await call(storage, 'applications', 'update', {app_id: record.id, fields: {apply_readiness: text, ...stage}}).then(() => true, unsaved);
    // Why (13 Dec 2026, the end-to-end run): the schedule stores checks with nobody pressing, and the window kept the list it read before them: the report said 8 jobs, Ready to send showed 6.
    if (stored) onStored(job.url, read);
    return true;
  }

  /**
   * One job: its kit when missing, then its stored check or a fresh read. `notices` says which of the kit's notices show: 'all' for a press on this one job (Apply, Redraft, a top match),
   * 'failures' for a batch or Ready's night (a job that could not be prepared is said; the rest is the batch's summary), 'none' for the Jobs check (each job's line says it). `form`: the form check is what was asked for, so while no form can be read nothing is drafted and the check says why. → {kit, check, stored}.
   */
  async function applyReadiness(job, {schedule = false, ...options} = {}) {
    if (schedule) return inTurn(job, options);
    asking++;
    try { return await inTurn(job, options); } finally { asking--; askedAt = clock().getTime(); }
  }
  /** Whether somebody's own check or draft is at work, or ended less than a minute ago (the next job of its list follows): the schedule prepares nothing meanwhile (lib/scheduled-apply.js). `schedule: true` marks the schedule's own. */
  const askedNow = () => asking > 0 || clock().getTime() - askedAt < 60 * 1000;

  // One check of a job at a time: a second one waits for the first and takes its kit and its read; what the first did not get (a failed draft, an unreadable page) is tried again. A Stop ends a check that waits, never an Apply press.
  // Why (14 Dec 2026, red main 49194028509): the schedule was reading a job when the person pressed Check, so its kit was drafted twice and the employer's page opened twice.
  async function inTurn(job, options) {
    const {url} = job, before = atWork.get(url), asked = cancels;
    const run = !before ? oneJob(job, options) : before.then(first => (options.form && cancels !== asked ? {kit: null, check: null, stored: false, cancelled: true}
      : oneJob(first?.drafted ? {...job, kit: true} : job, {...options, held: first?.check?.unreadable === true ? null : first?.check})));
    const done = run.then(result => ({check: result.check, drafted: !job.kit && result.kit?.ok === true}), () => null);
    atWork.set(url, done);
    try { return await run; } finally { if (atWork.get(url) === done) atWork.delete(url); }
  }

  async function oneJob(job, {notices = 'none', form = false, held: joined = null} = {}) {
    const asked = cancels, why = form ? cannotRead() : '';
    // Why (13 Dec 2026, seen in the owner's app and the twin): without the browser a check drafted every kit (about 40 s each, AI credit) and then read nothing, with no reason on any row.
    if (why) { const held = await keptCheck(job); return {kit: job.kit ? {ok: true} : null, check: held || {unreadable: true, why}, stored: !!held}; }
    // Why (14 Nov 2026, #4325, owner: "40s just to get ready?"): the kit draft is its own step with its own seconds, never hidden inside "Getting started".
    if (!job.kit && job.code) onStep({url: job.url, step: 'drafting'});
    const kit = job.kit || !job.code ? {ok: true} : await prepareKit(job.code, job.title || 'this job', {notices}).catch(error => ({ok: false, error: String(error?.message || error)}));
    // Why (8 Nov 2026, red main after #3573): a kit draft that ran and failed no longer blocks the form read; the read is still worth showing (kept only once a row exists), and the kit's reason travels with the result.
    if (kit.ok === false) log('apply', 'readiness: the kit was not drafted', {error: String(kit.error || kit.reason || '').slice(0, 200), refused: kit.refused === true});
    if (kit.refused === true) return {kit, check: null, stored: false};   // Why (8 Nov 2026, Gitar on #3578): a gate (Notion, move, allowance, no AI) starts nothing, neither the browser nor the match
    if (cancels !== asked) return {kit, check: null, stored: false, cancelled: true};
    const stored = await keptCheck(job) || joined;
    if (stored) return {kit, check: stored, stored: true};
    const read = await readForm(job);
    if (!read && cancels !== asked) return {kit, check: null, stored: false, cancelled: true};   // a read Stop cut short is not a result (jobs-triage.js)
    if (storable(read)) await save(job, read);
    else if (read && read.unreadable !== true) pending.keep(job, read);
    return {kit, check: read, stored: false};
  }

  /** The check's one match of the fresh simple forms; each form it judged whole is then stored with its match, the others wait for the app's next try. → {[url]: {missing, unjudged}}. Never throws. */
  const settle = async asked => (await matchForms(asked)).found;

  /** One job from start to verdict: applyReadiness, then its own questions matched and stored. For a job checked alone; a check of several matches them in one call (settle). → applyReadiness's answer, `check` with its match. */
  async function checkOne(job, options) {
    const done = await applyReadiness(job, options);
    if (!needsMatch(done.check)) return done;
    const matched = (await matchForms([askedOf(job.url, done.check)])).found[job.url];
    return matched ? {...done, check: {...done.check, match: matched}} : done;
  }

  return {storedCheck, keptCheck, compareAgain, applyReadiness, checkOne, askedNow, settle, retry, cancel: () => { cancels += 1; }};
}
