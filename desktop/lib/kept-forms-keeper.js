// The background controller's side of kept forms (lib/kept-forms.js): reads a held tab into its kept form at each step, at Ready, at a hand-over and when the computer goes away,
// puts the page's cookies back before a restored form loads, and drops the form when its job ends. A read that fails or hangs never holds up the fill.
// Guard: test/unit/main/kept-forms-keeper.test.js.
import {readFormEdit, readHandoff} from './live-view-handlers.js';
import {answersFromSnapshot} from './ready-handoff.js';
import {keptMissing} from './state-checks.js';
import {answersPlaced, reopenAnswers, waitingAnswers} from './after-check-answers.js';
import {sessionTabUrl} from './session-tab.js';
import {codePage} from './code-step.js';
import {FACT_UNSURE} from './answer-check.js';
import {ONCE} from './background-apply-restart.js';

// Whose start a reopened form's is when it is not sent as `held`: the person's own press, and the one refill after a restart of a form held at a site's check (owner, 24 Dec 2026).
const OWN_START = new Set(['person', ONCE]);

const READ_MS = 3000;   // one read of a held tab (its address, then the page): a busy browser is skipped, the next step reads again
// The hand-overs after which nothing of the form is wanted again: the person ended it, or the page or posting is gone. Any other (the app closed, a check, "Open in my browser") keeps it for "Fill it again", a Stop too (owner, 20 Dec 2026: "Yes, keep them (Recommended)"; Cancel still deletes it).
const ENDS = new Set(['cancelled', 'posting_gone', 'no_form']);   // words-ok: our own hand-off reason ids, not page knowledge
// Why (18 Dec 2026, QA N17): capture the held form during manual entry without reading and writing the whole form for each keystroke.
const EDIT_MS = 250;
const RECHECK_MS = 60_000, RECHECKS = 10;   // an answer the AI could not check yet is looked at again
const HANDED = new Set(['needs_user_handoff', 'manual_submit_required']);
// The hand-overs whose page is not the form: a check or a sign-in in front of it, and what came after a press with no confirmation (never filled again). An earlier copy stays as it was.
const NOT_THE_FORM = new Set(['captcha_preflight', 'sign_in_required', 'linkedin_signed_out', 'submission_outcome_unknown', 'not_sent']);   // words-ok: our own hand-off reason ids
/** Whether the page of a form handed over for `reason` is worth keeping: every reason but the ones that end it, and those whose page is not the form. */
const outlives = reason => !ENDS.has(reason) && !NOT_THE_FORM.has(reason);
const holdsAnswers = handoff => answersFromSnapshot(handoff?.snapshot?.fields).length > 0;
// Whether the form is the person's now, so what differs in its page is their doing: at Ready, and after any hand-over it outlives.
// Why (21 Dec 2026, seen live, A58): only three reasons counted, so a form that stood still was read at no quit, and what the person typed in it was not kept.
const editable = item => !item?.outcome && (item?.background?.state === 'ready_for_review' || (HANDED.has(item?.background?.state) && outlives(item.background.reason)));
const HELD_OPEN = new Set(['filling', 'waiting_to_submit']);   // the other states whose tab holds a form being or already filled
/** The first of the names kept-files.js left() gives, as the row says it: a name, `true` for a list that cannot be read, '' for none. Pure. */
export const fileLeftOf = names => (names.length ? names[0] || true : '');
const capped = (promise, ms) => Promise.race([promise, new Promise(resolve => { setTimeout(resolve, ms, null); })]);

/** `kept`: the kept forms; `page(session)`: the held tab's CDP address or null; `send(method, params)`: one command on the hidden browser. -> {snap, snapAll, outlives, keepEdit, settle, reseed, launch, has, sweep}. */
export function createFormKeeper({kept, page, send, read = readHandoff, readEdit = readFormEdit, log = () => {}, missing = () => {}, changed = null, factChanged = () => {}, readMs = READ_MS, editMs = EDIT_MS, recheckMs = RECHECK_MS}) {
  const edits = new Map(), rechecks = new Map(), unsure = new Map();   // rechecks: session -> its one timer; unsure: session -> the question whose answer could not be checked yet
  /**
   * Reads `item`'s held tab into its kept form; `byPerson`: the form was theirs to edit, so what differs is their doing. `handed`: read at or after a hand-over, where a
   * page with no answer in it (the form was never reached) makes no first copy. -> the kept form, or null (no tab, no answer in time, nothing to keep, a failure: logged).
   */
  async function snap(item, {byPerson = false, handed = false} = {}) {
    if (codePage(item.id)) return kept.read(item.id);   // the page asks for a code the site sent: nothing of it is read, in any language, and the copy from before the Send stays
    const unknown = () => { kept.unprove?.(item.id); return null; };   // a page we could not read proves nothing, also not what an earlier read had proven (kept-theirs.js)
    let handoff = null, saved = null;
    try {
      const address = await capped(page(item.id), readMs);
      handoff = address ? await capped(read(address), readMs) : null;
      if (handed && handoff && !kept.read(item.id) && !holdsAnswers(handoff)) return null;   // nothing filled in it: nothing lost
      if (handoff) kept.files?.seen(item.id, handoff.snapshot?.files);   // the page's own word on which file each slot holds
      saved = handoff ? kept.save(item.id, item.url, handoff, {byPerson}) : unknown();
    } catch (error) {
      log('apply', 'filled form not kept', {session: item.id, error: String(error?.message || error)});
      saved = unknown();
    }
    lost(item, {read: !!handoff, kept: !!saved || !!kept.read(item.id)});
    if (saved) oldFact(item.id).catch(() => {});   // not waited for: a fact changed during the fill is found here
    return saved;
  }
  /**
   * What the form's answers say of the saved facts behind them (lib/changed-facts.js): 'fact_changed' = one changed, told to `factChanged`, which has the form filled again (lib/refill-changed.js); 'fact_unsure' = a line reads
   * differently and the AI could not say yet whether it means something else: looked at again by itself, for RECHECKS minutes at most; '' = they stand.
   */
  async function oldFact(id, tries = RECHECKS) {
    if (!await changed?.held(id)) { unwatch(id); return ''; }
    if (await changed.held(id, {sure: true})) { unwatch(id); factChanged(); return 'fact_changed'; }   // words-ok: our own reason id
    if (tries > 0 && !rechecks.has(id)) rechecks.set(id, setTimeout(() => { rechecks.delete(id); oldFact(id, tries - 1).catch(() => {}); }, recheckMs).unref());
    unsure.set(id, (await changed.questions(id))[0] || '');
    return FACT_UNSURE;
  }
  // The check settled, or its form is gone: no later look, no question left over.
  function unwatch(id) { clearTimeout(rechecks.get(id)); rechecks.delete(id); unsure.delete(id); }
  /** A form that reached its answers has no kept form after this read (lib/state-checks.js keptMissing): told to `missing`, never allowed to break the read. */
  function lost(item, {read: wasRead, kept: has}) {
    try {
      const held = item.background || {}, code = keptMissing({reached: !!(held.readyAt || held.readyToSendAt || held.state === 'ready_for_review'), read: wasRead, kept: has});
      if (code) missing(item, code);
    } catch (error) { log('apply', 'kept check failed', {error: String(error?.message || error)}); }
  }
  // Why (22 Dec 2026, A168): the hand-back said only incomplete_or_uncertain, so what held a ready form could not be told from a stranger's log. Field ids and counts, never a word or a value.
  function heldSend(id, permit, {filesLeft, notTheirs}) {
    if (!permit.submit && (notTheirs || filesLeft?.length)) log('apply', 'send held: not proven theirs', {session: id, answers: notTheirs, fields: kept.unproven?.(id) || [], files: filesLeft?.length || 0, reason: permit.reason});
  }
  async function saveEdit(id, itemFor) {
    const at = kept.savedAt(id);
    if (at === null || codePage(id) || !editable(itemFor(id))) return null;
    const address = await capped(page(id), readMs);
    if (!address) return null;
    const handoff = await capped(readEdit(address), readMs);
    if (!handoff) { log('apply', 'manual form edit could not be read', {session: id}); return null; }
    return editable(itemFor(id)) ? kept.saveEdit(id, handoff, at) : null;
  }
  /** Coalesce live edits per session and return the time of the last successful write in the burst. */
  function keepEdit(id, itemFor) {
    const active = edits.get(id);
    if (active) { active.dirty = true; return active.done; }
    const entry = {dirty: true, done: null};
    entry.done = (async () => {
      let at = null;
      while (entry.dirty) {
        await new Promise(resolve => { setTimeout(resolve, editMs); });
        entry.dirty = false;
        at = (await saveEdit(id, itemFor)) ?? at;
      }
      return at;
    })().catch(() => { log('apply', 'manual form edit not kept', {session: id}); return null; }).finally(() => edits.delete(id));
    edits.set(id, entry);
    return entry.done;
  }
  /** At each state the controller keeps: a job that ended drops its form. A stopped one keeps it, with the files chosen for it: a fresh start takes those (launch). */
  const settle = (id, state) => { if (state?.state === 'receipt_confirmed' || (state?.manualOverride && ENDS.has(state.reason))) { unwatch(id); kept.forget(id); } };
  const matching = (id, url) => {
    const form = kept.read(id);
    return form?.session === id && (!url || sessionTabUrl(form.jobUrl, id) === sessionTabUrl(url, id)) ? form : null;
  };
  /** Before a restored form loads in the hidden browser: its page's cookies back (a session cookie dies with the browser). */
  async function reseed(id, url) {
    const cookies = matching(id, url)?.cookies || [];
    if (cookies.length) await send('Storage.setCookies', {cookies}).catch(error => log('apply', 'kept cookies not put back', {session: id, error: String(error?.message || error)}));
  }
  /**
   * The extension's start `job` of one claimed job (`claimed`: its state after the claim, `from`: its state before). A requeued job gets any matching cookies back
   * before its tab loads and says `restored` so the extension drops a dead tab's row. `resumed` marks an update recovery; it no longer changes consent: a resumed form follows Accept consents like any other (owner, 22 Dec 2026).
   * `held`: reopened afresh by itself, not by the person's press, so the extension expects its hand-over and still refuses a possible press or a bot check. -> the start to send.
   */
  async function launch(job, claimed, from) {
    if (from === 'queued') kept.files?.adopt(job.session, job.url);
    const command = claimed?.resumedAt ? {...job, resumed: true} : job;
    if ((!claimed?.restoredAt && !claimed?.resumedAt) || from !== 'queued') return command;
    kept.files?.unsee(job.session);
    kept.unprove?.(job.session);
    reopenAnswers(kept, job.session);
    await reseed(job.session, job.url);
    // A form filled again after a Submit with no result (lib/unsure-restore.js) is not `held`: the extension's own row still remembers that press and would turn it back; this run is a Background fill and never presses.
    return {...command, restored: true, ...(claimed.restoredAt && !OWN_START.has(claimed.reopenedBy) && !claimed.unsurePress ? {held: true} : {})};
  }
  /**
   * When the computer goes away (quit, sleep, lock): every form of `items` (the sessions) that a tab holds is read in. -> how many were kept.
   * It sweeps first, so a sign-in older than a day leaves the files then too, not only at the next start (review of #4853).
   */
  async function snapAll(items) {
    try { kept.sweep(); } catch (error) { log('apply', 'kept forms not swept', {error: String(error?.message || error)}); }
    return (await Promise.all(items.filter(item => item.background && !item.outcome && (HELD_OPEN.has(item.background.state) || editable(item))).map(item => snap(item, {byPerson: editable(item), handed: HANDED.has(item.background.state)})))).filter(Boolean).length;
  }
  /** Keeps what our server filled for `session` (lib/kept-forms.js saveServed). -> whether there is now a copy to go on from; a failure is logged, never thrown. */
  const keepServed = (session, url, handoff) => {
    try { return !!kept.saveServed(session, url, handoff); } catch (error) { log('apply', 'server form not kept', {session, error: String(error?.message || error)}); return false; }
  };
  return {keepServed, noteOpen: (session, url, open) => kept.noteOpen?.(session, url, open), savedAt: id => kept.savedAt?.(id) || 0, forget: id => kept.forget(id), waitingAnswers: id => waitingAnswers(kept, id), answersPlaced: (id, placed) => answersPlaced(kept, id, placed), snap, snapAll, outlives, keepEdit, settle, reseed, launch, has: (id, url) => !!matching(id, url) || !!kept.unread?.(id),   // one that cannot be read goes on in its own session too: a new one would fill as if nothing had been changed
    /** Why the one Submit gate sends nothing (lib/kept-forms.js notTheirs), '' when the page holds what the person left. */
    notTheirs: id => kept.notTheirs?.(id) || '', oldFact, unchecked: id => unsure.get(id) || '', heldSend, editable, sweep: () => kept.sweep(),
    /** The names of the files the person chose that the form is not known to hold (lib/kept-files.js): nothing is sent by itself while there is one. */
    filesLeft: id => kept.files?.left(id) || [],
    /** Whether the person chose a file by hand for the job at `url` (or for session `id`, also when its list cannot be read): only this computer has it. */
    ownFile: (url, id) => !!kept.files?.own(url, id),
    /** What the job's row asks to check: the first such file's name, `true` when the list cannot be read (no name to say), '' when none is left. */
    fileLeft: id => fileLeftOf(kept.files?.left(id) || [])};
}
