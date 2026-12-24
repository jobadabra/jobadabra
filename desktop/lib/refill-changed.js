// A filled form that waits (Ready to send, or with a question left) and holds an answer whose saved fact changed is filled again: the same run, in its own mode with its own confirmation, by the
// path a restarted hidden browser takes (background-apply-store.js restore), so it is judged again before anything can be sent.
// Why (A309, 24 Dec 2026, coordinator 27): the notice period became 0 months while three forms waited with "1 month": nothing told them.
// Invariants: nothing is pressed here; what the person did on the page is read in first, and a page that cannot be read stays as it is; a pressed, stopped or cancelled run never comes back (the store decides).
// A form goes round at most TRIES times in one run of the app: a site that puts its own draft back would send it round for ever; the send gate still refuses it, so it waits for the person.
// Guard: test/guards/safety/changed-fact-not-sent.test.js.
import {mayContinue} from './background-continue.js';
import {log as appLog} from './log.js';

const TRIES = 2;
const rounds = new Map();   // session id -> how many times it was filled again here
const WAITS = new Set(['ready_for_review', 'waiting_to_submit', 'needs_user_handoff']);   // words-ok: our own state ids
/** Pure: whether `item`'s filled form stands still, so filling it again cuts off no fill. */
export const standsFilled = item => !!item && !item.outcome && item.stuck !== 'stopped' && WAITS.has(item.background?.state) && mayContinue(item.background);

/** `items`: the Applying list; `parts`: the controller's heldParts; `changed`: lib/changed-facts.js. -> the session ids queued to be filled again. */
export async function refillChanged({items, parts, changed, log = appLog}) {
  const {store, keeper, browser, serial, reopen} = parts || {}, again = [];
  if (!store?.restore || !serial) return again;
  for (const item of items.filter(each => standsFilled(each) && (rounds.get(each.id) || 0) < TRIES)) {
    const count = await changed.held(item.id, {sure: true});   // never on a guess: a busy AI would send every form round again
    if (!count) continue;
    await serial(async () => {
      if (!standsFilled(item) || !await keeper.snap(item, {byPerson: keeper.editable(item)})) return;
      const state = await store.restore(item.url, item.id, {kept: true});
      if (state?.state !== 'queued') return;   // words-ok: our own state id
      await browser().closeSession(item.id).catch(() => false);
      await reopen(item, state);
      again.push(item.id);
      rounds.set(item.id, (rounds.get(item.id) || 0) + 1);
      log('apply', 'form filled again: a saved fact changed', {session: item.id, answers: count, mode: state.mode});
    }).catch(error => log('apply', 'form not filled again after a changed fact', {session: item.id, error: String(error?.message || error).slice(0, 200)}));
  }
  return again;
}
