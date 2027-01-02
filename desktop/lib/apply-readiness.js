// Apply readiness: the ONE step that gets a job ready to apply (spec docs/superpowers/specs/2026-11-07-apply-readiness-design.md, R1 of 3).
// Invariants: this file is the only owner of a job's readiness (its kit and its form check); the check is kept on the job's Applications record through the
// store layer (engine `applications update`), so the default store keeps it on this Mac and Notion only holds it when the person chose Notion; a stored check is
// valid while the posting is open (same posting date) and is read again only when the posting changed or a fill found a different form; an unreadable read (but a posting that is gone) and a
// simple form whose questions were never matched are never stored (not judged = not read on a guess); the latter waits with its questions in lib/pending-match.js and is matched again by the app.
// Why (7 Nov 2026, owner: "we should combine all of these 3 steps into one. One step does all 3 of them" · "I think it stays stable for the whole period of the job posting being active" · "the store" decides where it is kept).
import {awakeAgain} from './awake.js';
import {networkAgain} from './network-up.js';
import * as engine from './store/engine.js';
import {KEEP_MS as WAIT_MS, createPendingMatch} from './pending-match.js';
import {compareReads, matchReads} from './triage-match.js';
import {askedOf, consentMatch, consentRead, needsMatch, readsQuestions} from '../renderer/apply-triage-mode.js';
import {postingGone, wasSent} from '../renderer/open-to-apply.js';
import {keepMax, owesLook, whyOfRead} from '../renderer/max-automation.js';

import {VERSION, isFresh, rowCheck, unpack} from '../renderer/row-check.js';
export {VERSION, isFresh, rowCheck, unpack};   // the stored check's reading is pure and shared with the one Apply rule (renderer/row-check.js)
const CLOSED = 'Closed';   // the store's word for a posting that is gone, as an application's stage and as a match's status (src/desktop_jobs.py GONE)
const UNREAD_WAIT_MS = 60 * 60 * 1000;   // a new look that could not read the form is tried again after an hour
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
  const match = read.match ? {unjudged: read.match.unjudged || 0, unnamed: read.match.unnamed || 0, missing: (read.match.missing || []).filter(item => !(read.match.consents || []).some(fact => fact.label === item.label)), ...(read.match.consents?.length ? {consents: read.match.consents} : {}), ...(read.match.bySaved ? {bySaved: true} : {})} : undefined;
  for (const extra of [{questions: read.questions, picks: read.picks, consentControls: read.consentControls, match}, {match}, {match: match && {...match, missing: match.missing.slice(0, 5).map(item => ({...item, label: String(item.label).slice(0, 60)}))}}, {}]) {
    if (read.match?.bySaved && !extra.questions) continue;   // without its questions it could never be compared again: not stored, so the form is read anew
    const text = make(Object.fromEntries(Object.entries(extra).filter(([, value]) => value !== undefined)));
    if (text.length <= MAX_CHARS && (extra.match || !read.match)) return text;
  }
  return '';
}

// The same answer? By content: the stored match has its keys in another order (pack), so comparing the texts found a change every time and wrote the store for nothing.
const matchContent = match => [match.missing, match.unjudged || 0, match.unnamed || 0, match.consents || [], !!match.bySaved];
// A check that can change with what is saved: something is still asked, or something is not asked only because of a saved fact.
const restsOnSaved = match => !!(match?.missing?.length || match?.bySaved);
const sameMatch = (a, b) => JSON.stringify(matchContent(a)) === JSON.stringify(matchContent(b));

// Whether an Applications record already holds a drafted kit: the rule of src/desktop_jobs.py has_kit (its stage, or the Next step a draft writes, src/ai/kit.py next_step).
/** Whether the record's kit says this person is not eligible (src/ai/kit.py next_step). */
export const notEligible = record => /^⛔ Not eligible:/u.test(record?.next_step || '');
/** Whether the record already holds a drafted kit. */
export const kitIn = record => record?.stage === 'Kit ready' || /^(?:📝 Kit ready|⛔ Not eligible: )/u.test(record?.next_step || '');

// After a sleep the computer is not enough: the network can stay away for many minutes more (31 Dec 2026: 14 minutes).
const backOnline = async stop => { await awakeAgain(stop); await networkAgain(stop); };

/**
 * Builds the step. `prepareKit(code, name, {notices, again})` drafts a kit ({ok, error?, slept?}; `notices`: which of its notices show; `again`: a draft the computer's sleep cut off, `slept`, is made once more after `settled(stop)`); `readForm(job)` reads the form in the hidden browser (the L1 read, null when nothing was read);
 * `cannotRead()` says why no form can be read now ('noBrowser' | 'busy') or '' (lib/background-apply-controller.js);
 * `underWay(job)`: whether an application of it is under way or sent (lib/under-way.js);
 * `match(asked)` is the one question match of a check; `call` is the store call (lib/store/engine.js); `onStep({url, step})` tells the window a step started ('drafting' before a kit draft); `onStored(url, read)` hears every check that was stored, also a form that waited and has its match now.
 */
export function createReadiness({storage, prepareKit, settled = backOnline, readForm, match = asked => matchReads(storage, asked), compare = asked => compareReads(storage, asked), call = engine.call, clock = () => new Date(), log = () => {}, lift = async () => false, onStep = () => {}, onStored = () => {}, cannotRead = () => '', underWay = async () => false}) {
  let cancels = 0;   // counts Stops, so a check that was drafting a kit can tell one arrived before it opens the browser
  let asking = 0, askedAt = 0;   // the person's own checks and drafts: at work now, and when the last one ended
  let matching = 0;   // matches at work: the app's own retry waits for them
  const atWork = new Map();   // url -> the last check of that job still under way
  const pending = createPendingMatch(storage, clock);   // the forms whose questions no match has judged yet
  const unread = new Map();   // url -> when its new look could not be read: the stored check serves for an hour before the form is opened again
  const looksNow = (url, text) => owesLook(text, clock().getTime()) && !(clock().getTime() - unread.get(url) < UNREAD_WAIT_MS);
  const recordOf = url => call(storage, 'applications', 'get', {url}).catch(error => { log('apply', 'readiness: the record was not read', {error: String(error?.message || error).slice(0, 200)}); return null; });
  const current = read => consentRead(read, storage.settings?.());

  /**
   * The stored check of a job as a read (match included), or null when none, another posting's, or not ours. A form that needed the person's details is matched again from its stored questions
   * (verdicts are kept per question, so this is the saved details compared again). A compact read with consent evidence projects the saved match. An explicit form check can refresh that snapshot.
   */
  async function storedCheck(job, {refreshCompact = false} = {}) {
    const text = (await recordOf(String(job?.url || '')))?.apply_readiness, entry = unpack(text);
    if (!isFresh(entry, job) || looksNow(String(job.url), text)) return null;   // a job a captcha limited gets a new look at its form, at most once a week (renderer/max-automation.js)
    const {read} = entry;
    const shown = current(read);   // Why (#5072 Codex): a blocker the settings leave on a consent is compared with the saved answers too, so a saved answer clears it
    if (!restsOnSaved(shown.match)) return shown;
    if (!read.questions?.length) return !refreshCompact && read.match.consents?.length ? shown : null;
    const again = (await compare([askedOf(job.url, read)]).catch(() => ({})))?.[job.url];
    // Why (early review, 22 Dec 2026): ready only because of a saved fact, and not compared this time (failed, timed out): no finished check, never "ready".
    if (!again || again.unjudged !== 0) return read.match.bySaved && !shown.match.missing.length ? null : current(read);
    const updated = {...read, match: again};
    if (!sameMatch(again, read.match)) await saveCompared(job, updated, entry.at);
    return current(updated);
  }

  // A comparison is saved only over the check it was made from: a newer one (a fresh read, a closed or reposted posting) written meanwhile stays.
  async function saveCompared(job, read, at) {
    return unpack((await recordOf(job.url))?.apply_readiness)?.at === at && save(job, read);
  }

  /** storedCheck, or the read that still waits for its match (its answers not compared yet). For what a person looks at and for a check's own read: a batch, a schedule or a server reads storedCheck, a finished check. */
  async function keptCheck(job, options) {
    const stored = await storedCheck(job, options), entry = stored ? null : pending.of(String(job?.url || ''));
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
   * Compares every stored check that lacked something, or counts a saved fact, with what is saved now, in ONE go (no browser; the AI is asked only what the change can have settled, lib/triage-match.js compareReads), and stores those that changed; the window hears each (`onStored`). Called after a saved answer (lib/saved-answers.js).
   * Why (13 Dec 2026): only the job whose drawer was open was compared again, so the others still said "needs your answer" with the answer saved. -> how many changed.
   */
  async function compareAgain() {
    const rows = (await call(storage, 'applications', 'list', {stages: NOT_SENT}) || []).map(record => ({record, entry: unpack(record.apply_readiness)}))
      .filter(({record, entry}) => record.url && restsOnSaved(current(entry?.read || {}).match) && entry.read.questions?.length)
      // What still asks something goes first, so ready ones never crowd a waiting job out of the 50.
      .sort((a, b) => Number(!current(a.entry.read).match.missing?.length) - Number(!current(b.entry.read).match.missing?.length) || b.entry.at.localeCompare(a.entry.at)).slice(0, AT_ONCE);
    if (!rows.length) return 0;
    const found = await compare(rows.map(({record, entry}) => askedOf(record.url, entry.read))) || {};
    let changed = 0;
    for (const {record, entry} of rows) {
      const again = found[record.url];
      if (!again || again.unjudged !== 0 || sameMatch(again, entry.read.match)) continue;
      if (await saveCompared({url: record.url, posted_at: entry.posted}, {...entry.read, match: again}, entry.at)) changed += 1;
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
    const packed = pack(read, {posted: job.posted_at, now: clock()});
    const record = packed ? await recordOf(job.url) : null;
    // The job's automation limit (renderer/max-automation.js) stays: a new check alone never takes back a 'background' an earlier check or fill set (`checkLook` below may).
    const text = packed && keepMax(packed, record?.apply_readiness, read, read.checkLook || whyOfRead(read) ? clock().toISOString() : '');   // a check that met the captcha was a look too: not again before next week
    const unsaved = error => { log('apply', 'readiness: the check was not stored', {error: String(error?.message || error).slice(0, 200)}); return false; };
    const close = await closes(job, read, record);
    // No Applications row yet: the kit step makes it, the next check stores. A posting that is gone gets no kit, so its check waits in this Mac's list, and its match is closed when the site itself said so.
    if (!record?.id) {
      if (text && postingGone(read)) pending.keep(job, read);
      return close ? call(storage, 'matches', 'set_status', {url: job.url, status: CLOSED}).then(() => true, unsaved) : false;
    }
    const stage = close ? {stage: CLOSED} : {};
    const stored = await call(storage, 'applications', 'update', {app_id: record.id, fields: {apply_readiness: text, ...stage}}).then(() => true, unsaved);
    // Only the look that asked for a check, and found none by the page's reader and by the AI, lifts a captcha's limit (lib/lift-limit.js decides on the job's own records).
    if (stored && read.checkLook === 'none') await Promise.resolve().then(() => lift(job.url)).catch(error => log('apply', 'readiness: the limit was not lifted', {error: String(error?.message || error).slice(0, 200)}));
    // Why (13 and 21 Dec 2026): scheduled checks must reach the window even with nobody pressing, with the consent preference in effect when the check is published.
    if (stored) onStored(job.url, current(read));
    return true;
  }

  /**
   * One job: its kit when missing, then its stored check or a fresh read. `notices` says which of the kit's notices show: 'all' for a press on this one job (Apply, Redraft, a top match),
   * 'failures' for a batch or Ready's night (a job that could not be prepared is said; the rest is the batch's summary), 'none' for the Jobs check (each job's line says it). `form`: the form check is what was asked for, so while no form can be read nothing is drafted and the check says why. → {kit, check, stored}.
   */
  async function applyReadiness(job, {schedule = false, ...options} = {}) {
    if (schedule) return inTurn(job, {...options, schedule});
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

  // One kit. Why (24 Dec 2026, the owner's Mac on battery): a draft the computer's sleep cut off is no failure; it is made once more when the computer is awake and online again, unless Stop came first.
  async function draft(job, notices, stopped) {
    const make = again => prepareKit(job.code, job.title || 'this job', {notices, again}).catch(error => ({ok: false, error: String(error?.message || error)}));
    const first = await make(true);
    if (!first.slept || stopped()) return first;
    log('apply', 'readiness: the computer slept during the kit draft: it is made again once awake', {});
    await settled(stopped);
    return stopped() ? first : make(false);
  }

  /** One read of the job's form; a job a captcha limited also gets a new look for a check. A look nobody answered counts as one, so it is not taken again before next week. */
  async function freshRead(job, record) {
    const look = owesLook(record?.apply_readiness, clock().getTime()), read = await readForm(job, {look});
    if (look && read?.unreadable === true) unread.set(String(job.url), clock().getTime());
    return look && read && read.unreadable !== true ? {...read, checkLook: read.checkLook || 'unsure'} : read;
  }

  async function oneJob(job, {notices = 'none', form = false, held: joined = null, schedule = false} = {}) {
    const asked = cancels, why = form ? cannotRead() : '';
    // Why (A184, 22 Dec 2026): a sent job, as its record says (read once: it also says whether a kit is there, A289), has nothing left to check, whoever asks: its form is not opened. A redraft of its kit (or Ready's, sent meanwhile) still gets one.
    const record = await recordOf(String(job.url || '')), sent = wasSent(record);
    if (sent && form) return {kit: null, check: null, stored: false, sent: true};
    // Why (13 Dec 2026, seen in the owner's app and the twin): without the browser a check drafted every kit (about 40 s each, AI credit) and then read nothing, with no reason on any row.
    if (why) { const held = await keptCheck(job); return {kit: job.kit ? {ok: true} : null, check: held || {unreadable: true, why}, stored: !!held}; }
    // Why (24 Dec 2026, the owner's log): a schedule walks a list read when it began; another check had drafted this job's kit since, and it was drafted a second time. The person's own Redraft still drafts.
    const hasKit = job.kit || !job.code || (schedule && kitIn(record));
    // Why (14 Nov 2026, #4325, owner: "40s just to get ready?"): the kit draft is its own step with its own seconds, never hidden inside "Getting started"; no draft, no step (A289: also when only the record knows the kit).
    if (!hasKit) onStep({url: job.url, step: 'drafting'});
    const kit = hasKit ? {ok: true} : await draft(job, notices, () => cancels !== asked);
    // Why (8 Nov 2026, red main after #3573): a kit draft that ran and failed no longer blocks the form read; the read is still worth showing (kept only once a row exists), and the kit's reason travels with the result.
    if (kit.ok === false) log('apply', 'readiness: the kit was not drafted', {error: String(kit.error || kit.reason || '').slice(0, 200), refused: kit.refused === true});
    if (kit.refused === true) return {kit, check: null, stored: false};   // Why (8 Nov 2026, Gitar on #3578): a gate (Notion, move, allowance, no AI) starts nothing, neither the browser nor the match
    if (sent) return {kit, check: null, stored: false, sent: true};
    if (cancels !== asked) return {kit, check: null, stored: false, cancelled: true};
    const stored = await keptCheck(job, {refreshCompact: form}) || joined;
    if (stored) return {kit, check: stored, stored: true};
    const read = await freshRead(job, record);
    if (!read && cancels !== asked) return {kit, check: null, stored: false, cancelled: true};   // a read Stop cut short is not a result (jobs-triage.js)
    if (storable(read)) await save(job, read);
    else if (read && read.unreadable !== true) pending.keep(job, read);
    return {kit, check: read, stored: false};
  }

  /** The check's one match of the fresh simple forms; each form it judged whole is then stored with its match, the others wait for the app's next try. → {[url]: {missing, unjudged}}. Never throws. */
  // Why (#5072 Codex): a fresh match is a stored fact; the caller (a batch, Apply for me) sees it through the current settings, as a stored read does.
  const settle = async asked => Object.fromEntries(Object.entries((await matchForms(asked)).found).map(([url, match]) => [url, consentMatch(match, storage.settings?.())]));

  /** One job from start to verdict: applyReadiness, then its own questions matched and stored. For a job checked alone; a check of several matches them in one call (settle). → applyReadiness's answer, `check` with its match. */
  async function checkOne(job, options) {
    const done = await applyReadiness(job, options);
    const seen = result => (result.check ? {...result, check: current(result.check)} : result);
    if (!needsMatch(done.check)) return seen(done);
    const matched = (await matchForms([askedOf(job.url, done.check)])).found[job.url];
    return seen(matched ? {...done, check: {...done.check, match: matched}} : done);
  }

  return {storedCheck, keptCheck, compareAgain, applyReadiness, checkOne, askedNow, settle, retry, cancel: () => { cancels += 1; }};
}
