// Continue filling on a held Background form: the person's answers go into the page the hidden browser still holds, then the run goes on there (no new tab, no refill).
// Why (owner, 18 Dec 2026, via coordinator 27: "we have the session stored/saved and we just finish/continue it"; Continue filling on a held page "must fill only the newly answered fields
// into that same page and then go on"; the 0.9.71 retest, A01). A page that is gone keeps lib/fill-again.js (its kept copy). Plan docs/superpowers/plans/2026-12-19-held-page-answer.md.
// Invariants: nothing is pressed here, never Next or Submit (the extension's own judge decides a middle step's Next, as after any fill; a Full automation item submits only through
// store.reserve with its own stamp, after a fresh judgment); only a question hand-over of a 'fill' or Full automation run goes on (store.resume; owner, 19 Dec 2026: "Yes, carry on");
// an answer is written only into its one named field of the session's own tab (extension/background-session.mjs fieldIn).
import {answersInPage} from '../renderer/answers-in-page.js';
import {fullLabel} from './review.js';

const GOES_ON = 'incomplete_or_uncertain';   // words-ok: our own hand-off reason id, not page knowledge
export const ANSWERS_MAX = 30;   // answers in one press: the most questions a form report keeps pending (lib/review.js); more is refused whole, never cut (Codex on #4935)
export const ANSWER_MAX = 4000;   // characters of one answer, a long free-text field's room; extension/background-apply.js answerHeld keeps the same
export {answersInPage};
// One answer as the page takes it: a tick with the text the person read, the options they picked (the form's own words, by the field's key), or a typed value.
const answerOf = each => (typeof each?.tick === 'boolean' ? {key: String(each.key || ''), tick: each.tick, text: String(each.text || '')}
  : Array.isArray(each?.picks) ? {key: String(each.key || ''), picks: each.picks.map(String).filter(Boolean)}
  : typeof each?.choose === 'string' ? {key: String(each.key || ''), choose: each.choose, options: Array.isArray(each.options) ? each.options.map(String) : []} : {value: String(each?.value || '')});   // choose: the option of an agreement the person pressed (A163)
const writing = new Map();   // session -> its last write: one session's answers go in one at a time

/**
 * `item`: the Applying list's session. `answers`: [{label, value}] the person typed in the drawer, or {label, key, tick, text} for an agreement they ticked there after reading `text` (at most ANSWERS_MAX; the tick is copied to this one page and kept nowhere), or {label, key, picks} for the options they picked of a several-choice question. `parts`: the controller's {store, owner(), browser(), cache, serial}.
 * -> {ok: true, written: [{label, found, ok, armed}], judged} when at least one answer went in and the run goes on; {ok: false, gone: true} when the page is not held (the caller fills it
 * again from its kept copy); {ok: false, written} when any field did not take its answer (the form stays with the person; `written` says which went in); {ok: false, tooLong: true} for an answer past ANSWER_MAX ({tooMany: true} past ANSWERS_MAX answers)
 * (refused whole, never cut). `more`: the drawer still asks something else, so the answer is written and the run does not go on (A01 2/2, 19 Dec 2026: going on after each one refused the next); {ok: false, busy: true} when the hidden browser did not answer (the page may still be open: never a refill, the person tries again).
 */
export async function answerHeld(item, answers, parts, {more = false} = {}) {
  if (!item?.id) return {ok: false, gone: true};
  const before = writing.get(item.id), mine = Promise.resolve(before).catch(() => {}).then(() => writeHeld(item, answers, parts, more));
  writing.set(item.id, mine);
  try { return await mine; } finally { if (writing.get(item.id) === mine) writing.delete(item.id); }
}
async function writeHeld(item, answers, {store, owner, browser, cache, serial, keeper}, more) {
  if (!answersInPage(item)) return {ok: false, gone: true};
  const given = (Array.isArray(answers) ? answers : []).map(each => ({label: String(each?.label || '').slice(0, 1000), ...answerOf(each)}))
    .filter(each => each.label && (each.value || (each.key && (each.text || each.picks?.length || each.choose))));   // a tick without the text the person read is no tick
  if (given.length > ANSWERS_MAX) return {ok: false, tooMany: true};
  if (given.some(each => (each.value || '').length > ANSWER_MAX)) return {ok: false, tooLong: true};
  if (!given.length) return {ok: false, written: []};
  const pages = await browser().sessionsWithPage([item.id]).catch(() => null);   // a Set of the sessions whose tab is open (lib/background-browser.js); null: the browser did not answer
  if (!pages) return {ok: false, busy: true};
  if (!pages.has(item.id)) return {ok: false, gone: true};
  // The page gets each question's whole wording (A114); the answer comes back under the key the drawer holds. A key two questions have shared is written nowhere.
  if (given.some(each => !fullLabel(item.id, each.label))) return {ok: false, written: given.map(each => ({label: each.label, found: false, ok: false}))};
  const sent = await browser().answer(item.id, given.map(each => ({...each, label: fullLabel(item.id, each.label)})), {more}).catch(() => null);
  if (!Array.isArray(sent)) return {ok: false, busy: true};
  const written = sent.map((each, at) => (given[at] ? {...each, label: given[at].label} : each));
  // Why (A258): what the page took is saved now, so a crash or an update cannot lose it (a quit saves it too, a crash does not).
  if (written.some(each => each.ok)) await keeper?.snap(item, {byPerson: true, handed: true});
  // Codex/27 on #4935: an answer a field refused is never dropped. The run goes on only when every answer went in; otherwise the form stays with the person and the drawer keeps what
  // they typed and names the fields that did not take it (the ones that did are already in the page).
  if (!written.length || written.some(each => !each.ok)) return {ok: false, written};
  if (more) return {ok: true, written, judged: false, more: true};   // questions are left: the form stays the person's, its hand-over and reason untouched
  const judged = await goOnHeld(item, {store, owner, browser, cache, serial});
  if (judged === null) return {ok: false, written};
  return {ok: true, written, judged};
}

/** The held form goes on and is judged afresh where it stands. -> whether the judge answered (else it is held again as the question it was); null when the store did not let it go on. */
export async function goOnHeld(item, {store, owner, browser, cache, serial}) {
  const state = await serial(async () => {
    const resumed = await store.resume(item.url, item.id, owner());
    if (resumed) cache(item, resumed);
    return resumed;
  });
  if (!state) return null;
  const judged = await browser().goOn(item.id).catch(() => false);
  if (!judged) {   // the extension did not take it back (a Stop, the tab went): the form is the person's again, as it was
    const back = await serial(() => store.handoff(item.url, item.id, owner(), GOES_ON));
    if (back?.ok !== false) cache(item, back);
  }
  return judged;
}

/** A form in Ready to send whose page now leaves a required answer open (the person emptied it, or the page asks something new) is theirs to finish again: handed over on that question, as the
 * form check does. The `prepare` step makes the store refuse it once a Send may have been pressed: a read of the page must never replace that press. -> whether it was. */
export async function handBack(item, {store, owner, cache, serial}) {
  if (!item?.id) return false;
  const back = await serial(() => store.handoff(item.url, item.id, owner(), GOES_ON, () => true));
  if (back?.ok === false || !back) return false;
  cache(item, back);
  return true;
}
