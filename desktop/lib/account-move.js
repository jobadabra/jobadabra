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
/** The code for the account of `to` goes out now; `from`: the one it is on. */
export const began = (storage, to, from = '') => storage.saveSettings({accountCheck: {to: lower(to), ...(from ? {from: lower(from)} : {}), at: new Date().toISOString()}});
/** Nothing moved, or the person chose "Replace it" knowing that a copy is there. Writes only when something was open. */
export const settled = storage => { if (unsure(storage)) storage.saveSettings({accountCheck: null}); };
// The yes to the account's copy, and what follows from it (lib/settings-snapshot.js storeConsent), belong to the account it left: kept, they would copy to the other account, or delete its copy, unasked.
const STORE = ['storeConsent', 'storeId', 'storeStopped', 'storeCopiedAt', 'storeAsked'];
// A delete the person asked for while the move was still open can no longer be done from here (the old account does not know this computer any more), so the card says so for a while, and offers the delete again once
// this computer is back on that account (Server applying's read, 1 Jan 2027). `accountLeft`: {at, email: the account it was asked for, back}.
const TELL_MS = 14 * 24 * 3600 * 1000;
// `copy` is what a move back takes back by itself, so it is noted only with an account our site named: the copy's own (kept with its yes), else the one the site says the move left.
function leftBehind({hostedSearch: always, storeConsent, accountCheck, accountLeft}) {
  if (always?.deleteOwed || always?.ask?.owed || storeConsent?.owed) {
    const whose = storeConsent?.owed ? lower(storeConsent.copyOf || accountCheck?.from) : '';
    return {accountLeft: {at: new Date().toISOString(), email: whose || lower(accountCheck?.from || always?.email), ...(whose ? {copy: true, asked: storeConsent.owed} : {})}};
  }
  if (!accountLeft) return {};
  const back = !!accountLeft.email && accountLeft.email === accountCheck?.to;
  // The copy they asked to delete: owed again, once, or copying would go on there. Counted from when they asked (`asked`), so a copy agreed to since stays.
  return {accountLeft: {...accountLeft, back, ...(back ? {copy: undefined} : {})}, ...(back && accountLeft.copy ? {storeConsent: {yes: null, owed: accountLeft.asked || Date.parse(accountLeft.at)}} : {})};
}
/** A delete that can never reach its account from here (the site's 401): noted like one left behind by a move. `copy`: the copy's take-back was among what ended, asked at `asked`; `account`: whose copy it was.
 *  Only a note with that account takes the copy back by itself later: the last Always on address may be an account this computer has left since, whose copy nobody asked to delete. */
export function leftThere(storage, {copy = false, asked = 0, account = ''} = {}) {
  const {hostedSearch, accountLeft: was} = storage.settings(), whose = copy ? lower(account) : '', at = new Date().toISOString();
  if (!whose && was?.copy) {   // a take-back already noted for its account stays noted; only a delete at that same account renews it
    if (lower(hostedSearch?.email) === was.email) storage.saveSettings({accountLeft: {...was, at, removed: true}});
    return;
  }
  const email = whose || lower(hostedSearch?.email);
  if (!email) return;
  storage.saveSettings({accountLeft: {at, email, removed: true, ...(whose ? {copy: true, asked: (was?.email === email && was.asked) || asked || Date.now()} : {})}});
}
/** Whether a delete asked for here was left undone at the account this computer moved away from. */
export const notDeletedThere = (storage, now = Date.now()) => { const left = storage.settings().accountLeft; return !!left && !left.back && now - Date.parse(left.at) < TELL_MS; };
/** That note is one of `leftThere`'s: this computer was taken off the account, it did not move. */
export const removedThere = (storage, now = Date.now()) => notDeletedThere(storage, now) && !!storage.settings().accountLeft.removed;
/** Whether this computer is back on the account whose delete was left undone: the site then says what it still holds. */
export const backThere = storage => !!storage.settings().accountLeft?.back;
/** That matter is over: the site holds nothing of it any more, or the person chose to keep something there again. */
export const nothingLeft = storage => { if (backThere(storage)) storage.saveSettings({accountLeft: null}); };
const noStore = storage => Object.fromEntries(STORE.filter(key => storage.settings()[key] != null).map(key => [key, null]));
// Our site cannot be asked which phones may read a copy, so the ids once answered for stay through a move: for them the card never claims "off" by itself (lib/store-ask.js reads).
function phonesAnswered(storage) {
  const {storeAsked: mine, storePhonesMoved: before = []} = storage.settings();
  const ids = [...new Set([...before, ...(mine?.phones || []).map(one => one.slice(one.indexOf(':') + 1)), ...(mine?.reads || []), ...(mine?.unsure || [])])];
  return ids.length ? {storePhonesMoved: ids} : {};
}
// This computer's own notes of a job's Sends stay (lib/send-owner.js); its link and claim do not.
const unnamed = keys => Object.fromEntries(Object.entries(keys).map(([job, {urlKey: _link, claim: _claim, named: _named, ...mine}]) => [job, mine]));
/** It is on the other account: Always on is off here and no copy there counts as ours, so the next "Turn on" asks. A delete still owed was for the account it left, and must never reach this one. */
export function moved(storage) {
  // A word still owed about a Send goes on without the job's link and claim: they belong to the account it left (lib/send-owner.js).
  const words = (storage.settings().sendWords || []).map(({urlKey: _link, claim: _claim, chrome: _theirs, ...word}) => word);
  storage.saveSettings({...(words.length ? {sendWords: words} : {}), ...(storage.settings().sendKeys ? {sendKeys: unnamed(storage.settings().sendKeys)} : {}), ...phonesAnswered(storage), ...noStore(storage), ...leftBehind(storage.settings()), accountCheck: null, accountMoved: true, hostedSearch: {...storage.settings().hostedSearch, on: false, copiedAt: '', after: 0, hoursHeld: 0, deleteOwed: false, ask: undefined}});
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
