// The background controller's side of kept forms (lib/kept-forms.js): reads a held tab into its kept form at each step, at Ready and when the computer goes away,
// puts the page's cookies back before a restored form loads, and drops the form when its job ends. A read that fails or hangs never holds up the fill.
// Guard: test/unit/main/kept-forms-keeper.test.js.
import {readFormEdit, readHandoff} from './live-view-handlers.js';
import {sessionTabUrl} from './session-tab.js';

const READ_MS = 3000;   // one read of a held tab (its address, then the page): a busy browser is skipped, the next step reads again
// The hand-overs after which nothing of the form is wanted again: the person ended it, or the page or posting is gone. Any other (the app closed, a check, "Open in my browser") keeps it for "Fill it again", a Stop too (owner, 20 Dec 2026: "Yes, keep them (Recommended)"; Cancel still deletes it).
const ENDS = new Set(['cancelled', 'posting_gone', 'no_form', 'not_sent']);   // words-ok: our own hand-off reason ids, not page knowledge
// Why (18 Dec 2026, QA N17): capture the held form during manual entry without reading and writing the whole form for each keystroke.
const EDIT_MS = 250;
const editable = item => !item?.outcome && (item?.background?.state === 'ready_for_review' ||
  (['needs_user_handoff', 'manual_submit_required'].includes(item?.background?.state) && ['incomplete_or_uncertain', 'review_requested', 'captcha_runtime'].includes(item.background.reason)));   // words-ok: our own hand-off reason ids
const HELD_OPEN = new Set(['filling', 'ready_for_review', 'waiting_to_submit']);   // the states whose tab holds a form being or already filled
/** The first of the names kept-files.js left() gives, as the row says it: a name, `true` for a list that cannot be read, '' for none. Pure. */
export const fileLeftOf = names => (names.length ? names[0] || true : '');
const capped = (promise, ms) => Promise.race([promise, new Promise(resolve => { setTimeout(resolve, ms, null); })]);

/** `kept`: the kept forms; `page(session)`: the held tab's CDP address or null; `send(method, params)`: one command on the hidden browser. -> {snap, snapAll, keepEdit, settle, reseed, launch, has, sweep}. */
export function createFormKeeper({kept, page, send, read = readHandoff, readEdit = readFormEdit, log = () => {}, readMs = READ_MS, editMs = EDIT_MS}) {
  const edits = new Map();
  /** Reads `item`'s held tab into its kept form; `byPerson`: the form was theirs to edit, so what differs is their doing. -> the kept form, or null (no tab, no answer in time, a failure: logged). */
  async function snap(item, {byPerson = false} = {}) {
    const unknown = () => { kept.unprove?.(item.id); return null; };   // a page we could not read proves nothing, also not what an earlier read had proven (kept-theirs.js)
    try {
      const address = await capped(page(item.id), readMs);
      const handoff = address ? await capped(read(address), readMs) : null;
      if (handoff) kept.files?.seen(item.id, handoff.snapshot?.files);   // the page's own word on which file each slot holds
      return handoff ? kept.save(item.id, item.url, handoff, {byPerson}) : unknown();
    } catch (error) {
      log('apply', 'filled form not kept', {session: item.id, error: String(error?.message || error)});
      return unknown();
    }
  }
  async function saveEdit(id, itemFor) {
    const at = kept.savedAt(id);
    if (at === null || !editable(itemFor(id))) return null;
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
  const settle = (id, state) => { if (state?.state === 'receipt_confirmed' || (state?.manualOverride && ENDS.has(state.reason))) kept.forget(id); };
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
   * before its tab loads and says `restored` so the extension drops a dead tab's row. `resumed` keeps consent manual across an update recovery.
   * `held`: reopened afresh by itself, not by the person's press, so the extension expects its hand-over and still refuses a possible press or a bot check. -> the start to send.
   */
  async function launch(job, claimed, from) {
    if (from === 'queued') kept.files?.adopt(job.session, job.url);
    const command = claimed?.resumedAt ? {...job, resumed: true} : job;
    if ((!claimed?.restoredAt && !claimed?.resumedAt) || from !== 'queued') return command;
    kept.files?.unsee(job.session);
    kept.unprove?.(job.session);
    await reseed(job.session, job.url);
    return {...command, restored: true, ...(claimed.restoredAt && claimed.reopenedBy !== 'person' ? {held: true} : {})};
  }
  /**
   * When the computer goes away (quit, sleep, lock): every form of `items` (the sessions) that a tab holds is read in. -> how many were kept.
   * It sweeps first, so a sign-in older than a day leaves the files then too, not only at the next start (review of #4853).
   */
  async function snapAll(items) {
    try { kept.sweep(); } catch (error) { log('apply', 'kept forms not swept', {error: String(error?.message || error)}); }
    return (await Promise.all(items.filter(item => item.background && !item.outcome && HELD_OPEN.has(item.background.state)).map(item => snap(item, {byPerson: editable(item)})))).filter(Boolean).length;
  }
  return {snap, snapAll, keepEdit, settle, reseed, launch, has: (id, url) => !!matching(id, url) || !!kept.unread?.(id),   // one that cannot be read goes on in its own session too: a new one would fill as if nothing had been changed
    /** Why the one Submit gate sends nothing (lib/kept-forms.js notTheirs), '' when the page holds what the person left. */
    notTheirs: id => kept.notTheirs?.(id) || '', editable, sweep: () => kept.sweep(),
    /** The names of the files the person chose that the form is not known to hold (lib/kept-files.js): nothing is sent by itself while there is one. */
    filesLeft: id => kept.files?.left(id) || [],
    /** Whether the person chose a file by hand for the job at `url` (or for session `id`, also when its list cannot be read): only this computer has it. */
    ownFile: (url, id) => !!kept.files && (kept.files.has(url) || kept.files.left(id).length > 0),
    /** What the job's row asks to check: the first such file's name, `true` when the list cannot be read (no name to say), '' when none is left. */
    fileLeft: id => fileLeftOf(kept.files?.left(id) || [])};
}
