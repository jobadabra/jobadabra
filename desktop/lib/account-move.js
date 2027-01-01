// Which account this computer is on, while an e-mailed code that may move it to another one is on its way or its answer got lost (lib/email-join.js). Until the site says it, `settings.accountCheck` stands and
// nothing of Always on is uploaded or deleted: it could go over, or take away, the other account's copy. What the person sees stays as it was. Guard: test/journeys-restore-always-on.js.
// Why (1 Jan 2027, independent read): the site can move the computer while its answer is lost, late or finds the app closed. Switching Always on off in that moment was no way out: with nothing moved, the card said "off"
// while our servers went on searching.
import {log} from './log.js';

// A site that answered nothing may still finish the move after the app stopped waiting (8 s): "still the old account" counts only from here on.
export const SAME_AFTER_MS = 60 * 1000;
const lower = email => String(email || '').toLowerCase();

// A delete our servers have not confirmed ("Not deleted yet ... we try again") has to be done before the computer leaves that account: afterwards its key no longer reaches it, and the data would stay although the person was told
// it goes (found in review, 1 Jan 2027). lib/hosted-handlers.js says how: what our servers found is fetched first.
let finish = null;
/** Sets how an owed delete is finished: () -> {ok, error?}. */
export const finishDeleteWith = run => { finish = run; };
/** Finishes it now. Without a way to do it, it is not done. -> {ok, error?} */
export const finishDelete = async () => (finish ? finish() : {ok: false});

// What is on its way to our servers now. Why (Gitar on #5581): an upload that passed its check just before the code went out could land after the move, over the other account's copy. So the mark goes up first, which
// stops new ones, and the code waits for those already sent.
const LANDS_MS = 15 * 1000, flights = new WeakMap(), turn = () => new Promise(resolve => setImmediate(resolve));
/** Keeps `sending` (a promise of lib/hosted-search.js call) in the list until it ends. -> the same promise. */
export function flying(storage, sending) {
  const list = flights.get(storage) || new Set();
  flights.set(storage, list.add(sending));
  const gone = () => list.delete(sending);
  sending.then(gone, gone);
  return sending;
}
/** Waits until everything sent has ended, and what follows it here too. -> false when something still hangs after `ms`: then the code must not go. */
export async function landed(storage, ms = LANDS_MS) {
  let timer;
  const late = new Promise(resolve => { timer = setTimeout(resolve, ms, 'late'); });
  try {
    await turn();   // one that just passed its check is in the list after this
    while (flights.get(storage)?.size) { if (await Promise.race([Promise.allSettled([...flights.get(storage)]), late]) === 'late') return false; await turn(); }
    return true;
  } finally { clearTimeout(timer); }
}

/** Whether nobody can say yet which account this computer is on. */
export const unsure = storage => !!storage.settings().accountCheck;
/** The code for the account of `to` goes out now. */
export const began = (storage, to) => storage.saveSettings({accountCheck: {to: lower(to), at: new Date().toISOString()}});
/** Nothing moved, or the person chose "Replace it" knowing that a copy is there. Writes only when something was open. */
export const settled = storage => { if (unsure(storage)) storage.saveSettings({accountCheck: null}); };
// The yes to the account's copy, and what follows from it (lib/settings-snapshot.js storeConsent), belong to the account it left: kept, they would copy to the other account, or delete its copy, unasked.
const STORE = ['storeConsent', 'storeId', 'storeStopped', 'storeCopiedAt', 'storeAsked'];
// A delete the person asked for while the move was still open can no longer be done from here (the old account does not know this computer any more), so the card says so for a while (Server applying's read, 1 Jan 2027).
const TELL_MS = 14 * 24 * 3600 * 1000;
const leftBehind = ({hostedSearch: always, storeConsent, accountLeft}) => (always?.deleteOwed || always?.ask?.owed || storeConsent?.owed ? {accountLeft: {at: new Date().toISOString()}} : accountLeft ? {accountLeft: null} : {});
/** Whether a delete asked for here was left undone at the account this computer moved away from. */
export const notDeletedThere = (storage, now = Date.now()) => now - Date.parse(storage.settings().accountLeft?.at) < TELL_MS;
const noStore = storage => Object.fromEntries(STORE.filter(key => storage.settings()[key] != null).map(key => [key, null]));
/** It is on the other account: Always on is off here and no copy there counts as ours, so the next "Turn on" asks. A delete still owed was for the account it left, and must never reach this one. */
export function moved(storage) {
  storage.saveSettings({...leftBehind(storage.settings()), ...noStore(storage), accountCheck: null, accountMoved: true, hostedSearch: {...storage.settings().hostedSearch, on: false, copiedAt: '', after: 0, hoursHeld: 0, deleteOwed: false, ask: undefined}});
  log('hosted', 'this computer is on another account now: Always on is off here');
}

/** Whether it moved since a screen last read Always on: a "Turn off" or "Delete" pressed there was meant for the account it left, and must not delete the other one's copy. */
export const movedUnseen = storage => !!storage.settings().accountMoved;
/** A screen reads Always on now, so its buttons are for the account this computer is on. */
export const seen = storage => { if (movedUnseen(storage)) storage.saveSettings({accountMoved: null}); };

/** Asks the site when it is open. `ask`: () -> {ok, email}, the account this computer is on. `atOnce`: the old address counts at once (the person waits, and the call follows directly). -> 'same' | 'moved' | 'unsure'. */
export async function settle(storage, ask, {atOnce = false} = {}) {
  const open = storage.settings().accountCheck;
  if (!open) return 'same';
  const got = await ask();
  if (!got.ok) return 'unsure';
  if (lower(got.email) === open.to) { moved(storage); return 'moved'; }
  if (!atOnce && Date.now() - Date.parse(open.at) < SAME_AFTER_MS) return 'unsure';
  settled(storage);
  return 'same';
}
