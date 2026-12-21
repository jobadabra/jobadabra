// How a Send ended, from the page's own word after the press: shown on the card at once, then saved on the run, and saved again until the store takes it. Used by background-apply-controller.js.
// Why (21 Dec 2026, owner: "He should see the progress/status always"; A102, his first confirmed Send): the site had said yes, and for 41 s the drawer still said "waiting" and then "Finish the form".
// Invariants: nothing is pressed here. Only a press this app knows of is shown as confirmed before its save, and the store checks the same again; a store that knows of no such press takes the card back at once.
// Only the store's own refusal takes a shown confirmation back, never a failed save or an older state. Guard: test/unit/main/confirmed-send-shown.test.js.
import {savedAgain} from './saved-again.js';

/** store, latest, cache, itemFor: the controller's own. owner(): the hidden browser's id, started when needed. sent(item): Full automation's own confirmed Send, for the person's e-mail. -> {outcome(context, confirmed), settleReceipts()}. */
export function createOutcome({store, latest, cache, itemFor, owner, sent, log, now, wait}) {
  const unsaved = new Map();   // session -> {item, context, before, write}: confirmations the store has not taken yet; the item stays here, since the Applied mark may end its session first
  const takeBack = (item, before) => { latest.delete(item.id); cache(item, before); };   // the store knows of no such press: its own state shows again with the next poll
  const known = (state, {attempt, humanAt, owner: from}) => !!state && (attempt ? state.attempt === attempt && state.submittedAt > 0
    : state.owner === from && !state.manualOverride && Number.isFinite(humanAt) && humanAt >= state.queuedAt);
  // Why (8 Nov 2026, owner: "an e-mail for every automation"; 21 Dec 2026, asked from here because a confirmation may be saved later): only an attempt the app itself pressed (context.attempt) and the site confirmed
  // is Full automation sending; the person's own press never is. Told once, when the store has the confirmation.
  const tell = (item, context, state) => {
    if (!context.attempt || state.state !== 'receipt_confirmed') return;
    try { sent(item); } catch (error) { log('apply', `applied message not queued: ${error.message}`); }   // a mail that cannot be queued never undoes the receipt
  };
  // Shown now, saved next. -> the saved state, a refusal, or null: not saved, and asked again by settleReceipts.
  async function confirm(item, context, before, write) {
    cache(item, {...before, state: 'receipt_confirmed', manualOverride: false, reason: '', receiptAt: now(), unsaved: true});
    const failed = (error, tries) => log('apply', 'the confirmed Send was not saved, asked again', {session: item.id, tries, error: String(error?.message || '').slice(0, 120)});
    const state = await savedAgain(write, {failed, ...(wait ? {wait} : {})}).catch(() => null);
    if (!state) { log('apply', 'the confirmed Send could not be saved on its run', {session: item.id}); unsaved.set(item.id, {item, context, before, write}); }
    if (state?.ok === false) takeBack(item, before);
    return state;
  }
  async function outcome(context, confirmed) {
    const item = itemFor(context?.session);
    if (!item || !context.owner || context.owner !== await owner()) return {ok: false};
    const write = () => (!context.attempt && confirmed === true ? store.humanReceipt(item.url, item.id, context.owner, context.humanAt) : store.receipt(item.url, item.id, context.attempt, confirmed));
    const before = latest.get(item.id), state = confirmed === true && known(before, context) ? await confirm(item, context, before, write) : await write();
    if (!state) return {ok: true};   // still confirmed: the Applied mark follows, and says so when it fails too
    if (state.ok === false) return state;
    cache(item, state);
    if (confirmed === true) tell(item, context, state);
    return {ok: true};
  }
  /** The app's own timer: each confirmation still unsaved is written once more. */
  const settleReceipts = () => Promise.all([...unsaved].map(async ([id, {item, context, before, write}]) => {
    const state = await write().catch(() => null), open = !!itemFor(id);
    if (!state) return;
    unsaved.delete(id);
    if (state.ok === false) { if (open) takeBack(item, before); return; }
    if (open) cache(item, state);
    tell(item, context, state);
  }));
  return {outcome, settleReceipts};
}
