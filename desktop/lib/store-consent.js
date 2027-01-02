// The person's yes to the account's copy on our servers: kept on our site first, then here (GET, PUT and DELETE /api/store/consent, kind "store").
// On in the app (JOBADABRA_SERVER_STORE=0 turns it off), but only for the accounts our site opens it to: today the owner's alone (site STORE=owner, STORE_OWNER_ACCOUNT). For anyone else it answers "not open": never asked, nothing sent.
// Invariants: a yes counts here only after the site kept it and only for these words' version;
// a withdrawal counts here at once and is told to the site until it confirms. Spec: private jobadabra-web docs/superpowers/specs/2026-12-30-server-store-design.md. Guard: test/unit/main/store-consent.test.js.
import {refuseDelete} from './kept-there.js';
import {leftThere, movedUnseen, nothingLeft, unsure} from './account-move.js';
import {registerDevice} from './device-proof.js';
import * as hosted from './hosted-search.js';
import * as storeId from './store-id.js';
import {isTwin} from './twin.js';

const ROUTE = '/api/store/consent', KIND = 'store';
const ANSWER_MS = 8000;   // as long as a Send waits for the site's lock
const HELD_MS = 4000;   // how long a delete waits to hear whether it takes a copy too (held)
/** The version of the approved words this app shows. A changed word is a new version. */
export const WORDS_VERSION = 3;
/** The words that say EVERYTHING goes to our servers, private answers and recorded calls too (renderer/move-data.js; owner, 1 Jan 2027). Asked only before the move of the data (lib/server-move.js).
 *  A yes to them covers the copy's words too; a yes to the copy's words never covers these. The site takes them only once it says `whole` (its privacy page then says the same). */
export const WHOLE_WORDS = 4;
const yesVersion = theirs => (theirs.agreed !== true ? 0 : theirs.agreedVersion === WHOLE_WORDS ? WHOLE_WORDS : WORDS_VERSION);
/** Whether the server store is switched on for this run: unless JOBADABRA_SERVER_STORE=0 (`env`: the process's). Who may use it is the site's answer (`consentState`). */
export const storeOn = (env = process.env) => env.JOBADABRA_SERVER_STORE !== '0';

const usable = () => storeOn() && !isTwin();   // a twin runs on a copy of the owner's folder: it records nothing for them
const kept = storage => ({yes: null, owed: 0, ...storage.settings().storeConsent});
const keep = (storage, patch) => storage.saveSettings({storeConsent: {...kept(storage), ...patch}});
// Whose copy it is: the account our site names while the yes stands, kept with the yes and, once taken back, as `copyOf`. A note that takes the copy back later goes to that account only (lib/account-move.js).
const whose = storage => { const {yes, copyOf} = kept(storage); return yes ? yes.account || '' : copyOf || ''; };
const yesAt = (storage, version, at) => { const was = kept(storage).yes; return {version, at, ...(was?.at === at && was.account ? {account: was.account} : {})}; };
async function noteAccount(storage, options) {
  const {yes} = kept(storage);
  if (!yes?.at || yes.account) return;   // no time on it: two yeses could not be told apart once the answer is here
  const account = await hosted.accountOf(storage, options);
  if (account && kept(storage).yes?.at === yes.at) keep(storage, {yes: {...kept(storage).yes, account}});
}

/** The site keeps each phone's "Allow" inside the copy: with no copy, no phone reads it, and after a new yes each is asked again (lib/store-ask.js). */
export function forgetPhones(storage) {
  const {storeAsked: mine, storePhonesMoved} = storage.settings(), moved = storePhonesMoved || [];
  // A phone answered under another account stays on that list (an Allow may still stand there: after a move back the line must not read "off"). For this account's copy, now gone, it is off.
  if (mine?.phones?.length || mine?.reads?.length || mine?.unsure?.length || mine?.waiting?.length || moved.some(id => !mine?.no?.includes(id))) storage.saveSettings({storeAsked: {...mine, phones: [], reads: [], waiting: [], no: [...moved], ...(mine?.unsure ? {unsure: []} : {})}});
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
  return copyKept(storage) && [WORDS_VERSION, WHOLE_WORDS].includes(kept(storage).yes.version);
}

/** Whether they agreed that everything goes there. No request. */
export const agreedWhole = storage => copyKept(storage) && kept(storage).yes.version === WHOLE_WORDS;

/** Whether there is a copy of this account as far as this computer knows: a yes to older words counts too, since what it allowed is still stored. No request. */
export function copyKept(storage) {
  const mine = kept(storage);
  return usable() && !mine.owed && !!mine.yes && !closedNow(storage);
}

/** After Always on off or "Delete our copy of your data". `done`: what lib/hosted-search.js deleteData answered. ok = our servers hold nothing now, the copy included;
 * `kept` with 'copy' = a yes given after the ask, on another computer: it stays there, and the next look takes it over (consentState);
 * `nothing` = they were never asked, so the yes stays. Not confirmed: the person did take the copy back, so the yes goes here at once and that is told to the site until it confirms. */
export function erasedHere(storage, done) {
  if (done?.unreachable && usable()) {
    const {yes, owed} = kept(storage);
    if (yes || owed) leftThere(storage, {copy: true, asked: owed, account: whose(storage)});   // the one delete was the copy's too
    keep(storage, {yes: null, owed: 0, there: false}); forgetPhones(storage); forgetCopied(storage); return;
  }   // no account there for this computer: nothing is owed or said to be here
  if (!usable() || done?.nothing || done?.stored) return;   // stored: the copy there is the other account's, and nothing was deleted
  if (!done?.ok && !(deleting(storage) && kept(storage).yes)) return;
  keep(storage, {yes: null, owed: done.ok ? 0 : Date.now(), copyOf: whose(storage), ...(done.ok ? {there: !!done.kept?.includes?.('copy')} : {})});
  forgetPhones(storage);
  forgetCopied(storage);
}

/** Whether something of this account's copy is here: a yes, or a withdrawal still owed (lib/email-join.js asks before a move). */
export const concerned = storage => usable() && !!(kept(storage).yes || kept(storage).owed);

// Whether this account could have a copy: a yes was ever given here, or our site once said the store is open to it (kept as `known`). Everyone else is never asked, and no Send of theirs waits on it.
const mayHaveCopy = storage => { const mine = kept(storage); return !!(mine.known || mine.yes || mine.owed); };
const note = (storage, theirs) => { if (!kept(storage).known && (theirs.open === true || theirs.agreed === true || theirs.agreedAt)) keep(storage, {known: true}); };

// What a delete asks from while our site is silent (`there`): the last answer showed a yes or a copy's date, not merely an open store. Forgotten on a confirmed delete, an answer that shows none, and another
// account (lib/account-move.js drops all of storeConsent). Left open: a yes given on another computer since, with the site silent right now.
const shows = theirs => theirs.agreed === true || !!theirs.agreedAt;
const remember = (storage, answer) => { if (answer && !!kept(storage).there !== shows(answer)) keep(storage, {there: shows(answer)}); };   // `answer`: the site's `store` object, absent when it gave none

/** Whether this computer keeps a yes, also one to older words: the account then has had a copy, which another of its computers may be sending for (lib/send-owner.js). */
export const yesKept = storage => !!kept(storage).yes;

/** Tells the site a take-back it has not confirmed -> 'told' (or nothing was owed), 'kept' (told, and our site kept a newer copy), 'unreachable' (a 401, and the site has no account for this computer: the debt ends, and nothing is called deleted), or 'owed'.
 *  A 401 may only mean an unregistered secret (lib/device-proof.js), so the computer registers and asks once more before it gives up. */
async function payBack(storage, options) {
  if (refuseDelete(storage)) return 'told';   // nothing is owed for data that is kept there
  const asked = kept(storage).owed;
  if (!asked) return 'told';
  if (unsure(storage)) return 'owed';
  const tell = () => hosted.call(storage, ROUTE, {...options, method: 'DELETE', body: {kind: KIND, age: hosted.askedAge(asked)}});
  let told = await tell(), never = false;
  if (told.status === 401) {
    const registered = await registerDevice(storage, {fetcher: options.fetcher, again: true});
    if (registered === 'registered') told = await tell();
    never = told.status === 401 && ['registered', 'refused'].includes(registered) && await hosted.noAccountThere(storage, options);
  }
  // Refused because the account's data has moved to our servers (or is moving): nothing is owed, or the take-back would delete by itself once the data is back.
  if (told.status === 409) { keep(storage, {owed: 0, there: true}); return 'moved'; }
  // Also settled by a yes given since (`kept`): the look right after takes it over. This answer is for that withdrawal only.
  if ((told.ok || never) && kept(storage).owed === asked) keep(storage, {owed: 0, there: !!told.kept?.length});
  if (kept(storage).owed) return 'owed';
  if (never) leftThere(storage, {copy: true, asked, account: whose(storage)});
  return never ? 'unreachable' : told.kept?.length ? 'kept' : 'told';   // 'kept': told, and a copy agreed to since stayed
}

/** A withdrawal the site has not confirmed is told again. -> whether nothing is owed any more. */
export async function repeatWithdrawn(storage, options = {}) {
  return usable() && await payBack(storage, options) !== 'owed';
}

/** Asks the site what it holds. -> {open, agreed}. `open`: the site takes a yes now, in these very words. No answer is "not open": nothing is asked on a guess. */
export async function consentState(storage, options = {}) {
  const closed = () => ({open: false, agreed: agreed(storage)});
  if (!usable()) return closed();
  await repeatWithdrawn(storage, options);
  const got = await hosted.call(storage, ROUTE, options);
  const theirs = (got.ok && got[KIND]) || {};
  note(storage, theirs);
  remember(storage, got.ok && got[KIND]);
  if (theirs.open !== true || theirs.version !== WORDS_VERSION || closedNow(storage)) return closed();
  if ([WORDS_VERSION, WHOLE_WORDS].includes(kept(storage).yes?.version) && (theirs.agreedAt || '') !== kept(storage).yes.at) { forgetPhones(storage); forgetCopied(storage); }   // deleted, and perhaps agreed to again, on another computer
  // Not agreed, yet with a date: a yes to older words, whose copy is still there.
  keep(storage, {yes: theirs.agreed === true || theirs.agreedAt ? yesAt(storage, yesVersion(theirs), theirs.agreedAt || '') : null});   // the site's record is the truth, also after a restore
  if (!kept(storage).yes) forgetPhones(storage);   // no copy at all; a yes to older words keeps the copy, and each phone's Allow in it
  await noteAccount(storage, options);
  return {open: true, agreed: agreed(storage), ...(theirs.whole === WHOLE_WORDS ? {whole: true} : {})};
}

/**
 * Right before a Send, on a computer with no yes of its own: has the account one, in these words? -> 'yes' (kept here) | 'no' (also, without a request, when it could not have one) | 'refused' (our site will not take this computer, 401 or 403: an unreadable answer is not "no copy") | 'silent' (our site did not answer or failed: the Send waits, lib/send-owner.js).
 * A computer whose secret is not registered (401) registers and asks once more. 404 is 'no': with no such route the store is shut and the site checks no claim. The whole of it has one deadline.
 */
export async function accountYes(storage, {fetcher = globalThis.fetch, ...options} = {}) {
  if (!usable() || kept(storage).owed || !mayHaveCopy(storage)) return 'no';   // taken back here, or never anything to do with the store: not asked
  if (closedNow(storage) && kept(storage).yes) return 'silent';   // the copy cannot be used for now, so a Send could not be named: it waits (Server applying's reading, 1 Jan 2027)
  const deadline = AbortSignal.timeout(ANSWER_MS), within = (url, init) => fetcher(url, {...init, signal: deadline}), ask = () => hosted.call(storage, ROUTE, {...options, fetcher: within});
  let got = await ask();
  if (got.status === 401 && await registerDevice(storage, {fetcher: within, again: true}) === 'registered') got = await ask();
  if (got.status === 401 || got.status === 403) return 'refused';
  if (!got.ok) return got.error === hosted.NO_ANSWER || got.status === 429 || got.status >= 500 ? 'silent' : 'no';
  const theirs = got[KIND] || {};
  note(storage, theirs);
  remember(storage, got[KIND]);
  if (theirs.open !== true || theirs.version !== WORDS_VERSION || theirs.agreed !== true || kept(storage).owed) return 'no';
  keep(storage, {yes: yesAt(storage, yesVersion(theirs), theirs.agreedAt || '')});   // keeps whose copy it is
  return closedNow(storage) ? 'silent' : 'yes';
}

/** The copy on our servers, for Settings and before a delete: a yes to older words counts too, since what it allowed may still be stored. An unconfirmed take-back is told to the site again first. The site
 *  is asked every time, with `wait` ms for all of it. -> {at, owed, unknown?}: `at` = since when ('' for none), `owed` = taken back here, not confirmed there. No answer: what this computer knows, with
 *  `unknown` when that is no date but a reason to think there is a copy (a yes, an owed delete, `there`). null while switched off. */
export async function held(storage, {fetcher = globalThis.fetch, wait = HELD_MS, ...options} = {}) {
  if (!usable()) return null;
  const deadline = AbortSignal.timeout(wait), within = {...options, fetcher: (url, init) => fetcher(url, {...init, signal: deadline})};
  await repeatWithdrawn(storage, within);
  const got = await hosted.call(storage, ROUTE, within);
  const answer = got.ok && got.store;   // a 200 without it is not our site speaking (a proxy's page): no answer, not "no copy"
  remember(storage, answer);
  const {yes, owed, there} = kept(storage);
  const at = (answer ? answer.agreedAt : yes?.at) || '';
  const silent = !answer && (got.ok || got.error === hosted.NO_ANSWER || got.status === 401 || got.status === 429 || got.status >= 500);
  const unknown = silent && !at && !!(yes || owed || there);
  return {at, owed: !!owed || (deleting(storage) && !!(at || yes)), ...(unknown ? {unknown} : {})};
}

/** Whether the site takes the yes now, in these words (asks it; false when switched off or it does not answer). */
export const open = async (storage, options) => (await consentState(storage, options)).open;

/** The person said yes to the words on screen (`version`: which). -> {ok: true} once the site kept it, else {ok: false, error}: then nothing counts here. */
export async function give(storage, {version = WORDS_VERSION, ...options} = {}) {
  // A delete still owed goes first: our site keeps the old copy, each phone's Allow in it, until it arrives, and a yes must not clear the debt.
  if (!usable() || closedNow(storage) || !await repeatWithdrawn(storage, options)) return {ok: false, error: 'not available'};
  const sent = await hosted.call(storage, ROUTE, {...options, method: 'PUT', body: {kind: KIND, version}});
  if (!sent.ok) return {ok: false, error: sent.error};
  if (!copyKept(storage)) forgetCopied(storage);   // a yes to changed words keeps the copy that is there
  keep(storage, {yes: {version, at: sent.agreedAt || ''}, owed: 0, known: true, there: true});
  storeId.forget(storage);   // a yes given again: the next answer names the store
  await noteAccount(storage, options);
  nothingLeft(storage);
  return {ok: true};
}

/** Taken back: gone here at once, then told to the site (again later when it does not answer). -> {ok: true} when the site confirmed. */
export async function withdraw(storage, options = {}) {
  if (!usable()) return {ok: false, error: 'not available'};
  const refused = refuseDelete(storage);
  if (refused) return refused;
  if (movedUnseen(storage)) return {ok: false, stored: true};   // pressed on a card drawn before this computer changed accounts
  // "Try again" is the same ask and keeps its time, so a copy agreed to since stays; with a yes on show it is a new one.
  const {yes, owed} = kept(storage);
  keep(storage, {yes: null, owed: (!yes && owed) || Date.now(), copyOf: whose(storage), known: true});
  storeId.forget(storage);
  // The site keeps each phone's "Allow" inside the copy, so it goes too: with a new yes each phone is asked again (store-ask.js), or it would stay shut out unasked.
  forgetPhones(storage);
  forgetCopied(storage);
  const paid = await payBack(storage, options);
  if (paid === 'moved') { keep(storage, {yes}); return {ok: false, stored: true}; }   // nothing was taken back: the yes stands, as our site holds it
  return {ok: paid === 'told' || paid === 'kept', ...(paid === 'kept' ? {kept: true} : {}), ...(paid === 'unreachable' ? {left: true} : {})};
}
