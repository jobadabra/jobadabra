// The person's yes to the account's copy on our servers: kept on our site first, then here (GET, PUT and DELETE /api/store/consent, kind "store").
// Off for everyone until the server store ships (JOBADABRA_SERVER_STORE=1): no request, never open, never agreed. Invariants: a yes counts here only after the site kept it and only for these words' version;
// a withdrawal counts here at once and is told to the site until it confirms. Spec: private jobadabra-web docs/superpowers/specs/2026-12-30-server-store-design.md. Guard: test/unit/main/store-consent.test.js.
import {movedUnseen, nothingLeft, unsure} from './account-move.js';
import {registerDevice} from './device-proof.js';
import * as hosted from './hosted-search.js';
import * as storeId from './store-id.js';
import {isTwin} from './twin.js';

const ROUTE = '/api/store/consent', KIND = 'store';
const ANSWER_MS = 8000;   // as long as a Send waits for the site's lock
/** The version of the approved words this app shows. A changed word is a new version. */
export const WORDS_VERSION = 2;
/** Whether the server store is switched on for this run: only JOBADABRA_SERVER_STORE=1 (`env`: the process's). */
export const storeOn = (env = process.env) => env.JOBADABRA_SERVER_STORE === '1';

const usable = () => storeOn() && !isTwin();   // a twin runs on a copy of the owner's folder: it records nothing for them
const kept = storage => ({yes: null, owed: 0, ...storage.settings().storeConsent});
const keep = (storage, patch) => storage.saveSettings({storeConsent: {...kept(storage), ...patch}});

/** The site keeps each phone's "Allow" inside the copy: with no copy, no phone reads it, and after a new yes each is asked again (lib/store-ask.js). */
export function forgetPhones(storage) {
  const {storeAsked: mine, storePhonesMoved} = storage.settings(), moved = storePhonesMoved || [];
  // A phone answered under another account stays on that list (an Allow may still stand there: after a move back the line must not read "off"). For this account's copy, now gone, it is off.
  if (mine?.phones?.length || mine?.reads?.length || mine?.unsure?.length || moved.some(id => !mine?.no?.includes(id))) storage.saveSettings({storeAsked: {...mine, phones: [], reads: [], no: [...moved], ...(mine?.unsure ? {unsure: []} : {})}});
}
// What the card says about a copy (lib/store-run.js) ends with that copy: over a new, still empty one the old time would be wrong.
const forgetCopied = storage => { const {storeCopiedAt, storeStopped} = storage.settings(); if (storeCopiedAt || storeStopped) storage.saveSettings({storeCopiedAt: null, storeStopped: null}); };
// A delete of everything our servers hold that they have not confirmed (lib/hosted-search.js erase): when it is done it takes any copy, a new one too. So until then nothing is sent, and no new yes is taken.
// Also while an import waits for our site's word on whether that delete still stands (`ask.owed`, lib/hosted-search.js askAfterImport).
const deleting = storage => { const {deleteOwed, ask} = hosted.state(storage); return !!(deleteOwed || ask?.owed); };
// Nor while nobody can say which account this computer is on (lib/account-move.js): it would reach the other account's copy.
const closedNow = storage => deleting(storage) || unsure(storage);

/** Whether this computer holds a yes for the current words, and may send. No request. */
export function agreed(storage) {
  return copyKept(storage) && kept(storage).yes.version === WORDS_VERSION;
}

/** Whether there is a copy of this account as far as this computer knows: a yes to older words counts too, since what it allowed is still stored. No request. */
export function copyKept(storage) {
  const mine = kept(storage);
  return usable() && !mine.owed && !!mine.yes && !closedNow(storage);
}

/** After Always on off or "Delete our copy of your data". `done`: what lib/hosted-search.js deleteData answered. ok = our servers hold nothing now, the copy included, also when they knew no account (then without a receipt);
 * `nothing` = they were never asked, so the yes stays. Not confirmed: the person did take the copy back, so the yes goes here at once and that is told to the site until it confirms. */
export function erasedHere(storage, done) {
  if (!usable() || done?.nothing || done?.stored) return;   // stored: the copy there is the other account's, and nothing was deleted
  if (!done?.ok && !(deleting(storage) && kept(storage).yes)) return;
  keep(storage, {yes: null, owed: done.ok ? 0 : Date.now()});
  forgetPhones(storage);
  forgetCopied(storage);
}

/** Whether something of this account's copy is here: a yes, or a withdrawal still owed (lib/email-join.js asks before a move). */
export const concerned = storage => usable() && !!(kept(storage).yes || kept(storage).owed);

// Whether this account could have a copy: a yes was ever given here, or our site once said the store is open to it (kept as `known`). Everyone else is never asked, and no Send of theirs waits on it.
const mayHaveCopy = storage => { const mine = kept(storage); return !!(mine.known || mine.yes || mine.owed); };
const note = (storage, theirs) => { if (!kept(storage).known && (theirs.open === true || theirs.agreed === true || theirs.agreedAt)) keep(storage, {known: true}); };

/** Whether this computer keeps a yes, also one to older words: the account then has had a copy, which another of its computers may be sending for (lib/send-owner.js). */
export const yesKept = storage => !!kept(storage).yes;

/** A withdrawal the site has not confirmed is told again. -> whether nothing is owed any more. */
export async function repeatWithdrawn(storage, options = {}) {
  if (!usable()) return false;
  const asked = kept(storage).owed;
  if (asked && unsure(storage)) return false;
  if (asked) {
    const told = await hosted.call(storage, ROUTE, {...options, method: 'DELETE', body: {kind: KIND}});
    if (told.ok && kept(storage).owed === asked) keep(storage, {owed: 0});   // this answer is for that withdrawal only
  }
  return !kept(storage).owed;
}

/** Asks the site what it holds. -> {open, agreed}. `open`: the site takes a yes now, in these very words. No answer is "not open": nothing is asked on a guess. */
export async function consentState(storage, options = {}) {
  const closed = () => ({open: false, agreed: agreed(storage)});
  if (!usable()) return closed();
  await repeatWithdrawn(storage, options);
  const got = await hosted.call(storage, ROUTE, options);
  const theirs = (got.ok && got[KIND]) || {};
  note(storage, theirs);
  if (theirs.open !== true || theirs.version !== WORDS_VERSION || closedNow(storage)) return closed();
  if (theirs.version === kept(storage).yes?.version && (theirs.agreedAt || '') !== kept(storage).yes.at) { forgetPhones(storage); forgetCopied(storage); }   // deleted, and perhaps agreed to again, on another computer
  // Not agreed, yet with a date: a yes to older words, whose copy is still there.
  keep(storage, {yes: theirs.agreed === true || theirs.agreedAt ? {version: theirs.agreed === true ? WORDS_VERSION : 0, at: theirs.agreedAt || ''} : null});   // the site's record is the truth, also after a restore
  if (!kept(storage).yes) forgetPhones(storage);   // no copy at all; a yes to older words keeps the copy, and each phone's Allow in it
  return {open: true, agreed: agreed(storage)};
}

/**
 * Right before a Send, on a computer with no yes of its own: has the account one, in these words? -> 'yes' (kept here) | 'no' (also, without a request, when it could not have one) | 'silent' (our site did not answer or failed: the Send waits, lib/send-owner.js).
 * A computer the site refuses (401, its secret not registered) registers and asks once more, then goes on as with no copy: it would wait for ever.
 */
export async function accountYes(storage, {fetcher = globalThis.fetch, ...options} = {}) {
  if (!usable() || kept(storage).owed || !mayHaveCopy(storage)) return 'no';   // taken back here, or never anything to do with the store: not asked
  if (closedNow(storage) && kept(storage).yes) return 'silent';   // the copy cannot be used for now, so a Send could not be named: it waits (Server applying's reading, 1 Jan 2027)
  const within = (url, init) => fetcher(url, {...init, signal: AbortSignal.timeout(ANSWER_MS)}), ask = () => hosted.call(storage, ROUTE, {...options, fetcher: within});
  let got = await ask();
  if (got.status === 401 && await registerDevice(storage, {fetcher: within, again: true}) === 'registered') got = await ask();
  if (!got.ok) return got.error === hosted.NO_ANSWER || got.status === 429 || got.status >= 500 ? 'silent' : 'no';
  const theirs = got[KIND] || {};
  note(storage, theirs);
  if (theirs.open !== true || theirs.version !== WORDS_VERSION || theirs.agreed !== true || kept(storage).owed) return 'no';
  keep(storage, {yes: {version: WORDS_VERSION, at: theirs.agreedAt || ''}});
  return closedNow(storage) ? 'silent' : 'yes';
}

/** The copy on our servers, for Settings: a yes to older words counts too, since what it allowed may still be stored. An unconfirmed take-back is told to the site again first.
 *  -> {at, owed}: `at` = since when ('' for none), `owed` = taken back here, not confirmed there. No answer: what this computer knows. null while switched off. */
export async function held(storage, options = {}) {
  if (!usable()) return null;
  await repeatWithdrawn(storage, options);
  const got = await hosted.call(storage, ROUTE, options), {yes, owed} = kept(storage);
  const at = (got.ok ? got.store?.agreedAt : yes?.at) || '';
  return {at, owed: !!owed || (deleting(storage) && !!(at || yes))};
}

/** Whether the site takes the yes now, in these words (asks it; false when switched off or it does not answer). */
export const open = async (storage, options) => (await consentState(storage, options)).open;

/** The person said yes to the words on screen. -> {ok: true} once the site kept it, else {ok: false, error}: then nothing counts here. */
export async function give(storage, options = {}) {
  // A delete still owed goes first: our site keeps the old copy, each phone's Allow in it, until it arrives, and a yes must not clear the debt.
  if (!usable() || closedNow(storage) || !await repeatWithdrawn(storage, options)) return {ok: false, error: 'not available'};
  const sent = await hosted.call(storage, ROUTE, {...options, method: 'PUT', body: {kind: KIND, version: WORDS_VERSION}});
  if (!sent.ok) return {ok: false, error: sent.error};
  if (!copyKept(storage)) forgetCopied(storage);   // a yes to changed words keeps the copy that is there
  keep(storage, {yes: {version: WORDS_VERSION, at: sent.agreedAt || ''}, owed: 0, known: true});
  storeId.forget(storage);   // a yes given again: the next answer names the store
  nothingLeft(storage);
  return {ok: true};
}

/** Taken back: gone here at once, then told to the site (again later when it does not answer). -> {ok: true} when the site confirmed. */
export async function withdraw(storage, options = {}) {
  if (!usable()) return {ok: false, error: 'not available'};
  if (movedUnseen(storage)) return {ok: false, stored: true};   // pressed on a card drawn before this computer changed accounts
  keep(storage, {yes: null, owed: Date.now(), known: true});
  storeId.forget(storage);
  // The site keeps each phone's "Allow" inside the copy, so it goes too: with a new yes each phone is asked again (store-ask.js), or it would stay shut out unasked.
  forgetPhones(storage);
  forgetCopied(storage);
  return {ok: await repeatWithdrawn(storage, options)};
}
