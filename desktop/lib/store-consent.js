// The person's yes to the account's copy on our servers: kept on our site first, then here (GET, PUT and DELETE /api/store/consent, kind "store").
// On in the app (JOBADABRA_SERVER_STORE=0 turns it off), but only for the accounts our site opens it to: today the owner's alone (site STORE=owner, STORE_OWNER_ACCOUNT). For anyone else it answers "not open": never asked, nothing sent.
// Invariants: a yes counts here only after the site kept it and only for these words' version;
// a withdrawal counts here at once and is told to the site until it confirms. Spec: private jobadabra-web docs/superpowers/specs/2026-12-30-server-store-design.md. Guard: test/unit/main/store-consent.test.js.
import * as hosted from './hosted-search.js';
import {isTwin} from './twin.js';

const ROUTE = '/api/store/consent', KIND = 'store';
/** The version of the approved words this app shows. A changed word is a new version. */
export const WORDS_VERSION = 2;
/** Whether the server store is switched on for this run: unless JOBADABRA_SERVER_STORE=0 (`env`: the process's). Who may use it is the site's answer (`consentState`). */
export const storeOn = (env = process.env) => env.JOBADABRA_SERVER_STORE !== '0';

const usable = () => storeOn() && !isTwin();   // a twin runs on a copy of the owner's folder: it records nothing for them
const kept = storage => ({yes: null, owed: 0, ...storage.settings().storeConsent});
const keep = (storage, patch) => storage.saveSettings({storeConsent: {...kept(storage), ...patch}});

/** Whether this computer holds a yes for the current words. No request. */
export function agreed(storage) {
  const mine = kept(storage);
  return usable() && !mine.owed && mine.yes?.version === WORDS_VERSION;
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

/** Taken back: gone here at once, then told to the site (again later when it does not answer). -> {ok: true} when the site confirmed. */
export async function withdraw(storage, options = {}) {
  if (!usable()) return {ok: false, error: 'not available'};
  keep(storage, {yes: null, owed: Date.now()});
  return {ok: await repeatWithdrawn(storage, options)};
}
