// The person's yes to the account's copy on our servers: kept on our site first, then here (GET, PUT and DELETE /api/store/consent, kind "store").
// Off for everyone until the server store ships (JOBADABRA_SERVER_STORE=1): no request, never open, never agreed. Invariants: a yes counts here only after the site kept it and only for these words' version;
// a withdrawal counts here at once and is told to the site until it confirms. Spec: private jobadabra-web docs/superpowers/specs/2026-12-30-server-store-design.md. Guard: test/unit/main/store-consent.test.js.
import * as hosted from './hosted-search.js';
import {isTwin} from './twin.js';

const ROUTE = '/api/store/consent', KIND = 'store';
/** The version of the approved words this app shows. A changed word is a new version. */
export const WORDS_VERSION = 2;
/** Whether the server store is switched on for this run: only JOBADABRA_SERVER_STORE=1 (`env`: the process's). */
export const storeOn = (env = process.env) => env.JOBADABRA_SERVER_STORE === '1';

const usable = () => storeOn() && !isTwin();   // a twin runs on a copy of the owner's folder: it records nothing for them
const kept = storage => ({yes: null, owed: 0, ...storage.settings().storeConsent});
const keep = (storage, patch) => storage.saveSettings({storeConsent: {...kept(storage), ...patch}});

/** Whether this computer holds a yes for the current words. No request. */
export function agreed(storage) {
  const mine = kept(storage);
  return usable() && !mine.owed && mine.yes?.version === WORDS_VERSION;
}

/** After Always on off or "Delete our copy of your data". `done`: what lib/hosted-search.js deleteData answered. ok = our servers hold nothing now, the copy included, also when they knew no account (then without a receipt);
 * `nothing` = they were never asked, so the yes stays. */
export function erasedHere(storage, done) {
  if (!usable() || !done?.ok || done.nothing) return;
  keep(storage, {yes: null, owed: 0});
  forgetPhones(storage);
}

/** A withdrawal the site has not confirmed is told again. -> whether nothing is owed any more. */
export async function repeatWithdrawn(storage, options = {}) {
  if (!usable()) return false;
  const asked = kept(storage).owed;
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
  if (theirs.open !== true || theirs.version !== WORDS_VERSION) return closed();
  keep(storage, {yes: theirs.agreed === true ? {version: WORDS_VERSION, at: theirs.agreedAt || ''} : null});   // the site's record is the truth, also after a restore
  return {open: true, agreed: agreed(storage)};
}

/** The copy on our servers, for Settings: a yes to older words counts too, since what it allowed may still be stored. An unconfirmed take-back is told to the site again first.
 *  -> {at, owed}: `at` = since when ('' for none), `owed` = taken back here, not confirmed there. No answer: what this computer knows. null while switched off. */
export async function held(storage, options = {}) {
  if (!usable()) return null;
  await repeatWithdrawn(storage, options);
  const got = await hosted.call(storage, ROUTE, options), {yes, owed} = kept(storage);
  return {at: (got.ok ? got.store?.agreedAt : yes?.at) || '', owed: !!owed};
}

/** Whether the site takes the yes now, in these words (asks it; false when switched off or it does not answer). */
export const open = async (storage, options) => (await consentState(storage, options)).open;

/** The person said yes to the words on screen. -> {ok: true} once the site kept it, else {ok: false, error}: then nothing counts here. */
export async function give(storage, options = {}) {
  if (!usable()) return {ok: false, error: 'not available'};
  const sent = await hosted.call(storage, ROUTE, {...options, method: 'PUT', body: {kind: KIND, version: WORDS_VERSION}});
  if (!sent.ok) return {ok: false, error: sent.error};
  keep(storage, {yes: {version: WORDS_VERSION, at: sent.agreedAt || ''}, owed: 0});
  return {ok: true};
}

/** The site keeps each phone's "Allow" inside the copy: when that ends, each phone is asked about again (store-ask.js). */
export function forgetPhones(storage) {
  if (storage.settings().storeAsked) storage.saveSettings({storeAsked: {...storage.settings().storeAsked, phones: []}});
}

/** Taken back: gone here at once, then told to the site (again later when it does not answer). -> {ok: true} when the site confirmed. */
export async function withdraw(storage, options = {}) {
  if (!usable()) return {ok: false, error: 'not available'};
  keep(storage, {yes: null, owed: Date.now()});
  // The site keeps each phone's "Allow" inside the copy, so it goes too: with a new yes each phone is asked again (store-ask.js), or it would stay shut out unasked.
  forgetPhones(storage);
  return {ok: await repeatWithdrawn(storage, options)};
}
