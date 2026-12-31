// The person's yes to the account's copy on our servers ('store') and to keeping sensitive details there ('sensitive'): kept on our site first, then here (GET, PUT and DELETE /api/store/consent).
// Off for everyone until the server store ships (JOBADABRA_SERVER_STORE=1): no request, never open, never agreed. Invariants: a yes counts here only after the site kept it and only for these words' version;
// a withdrawal counts here at once and is told to the site until it confirms; taking back 'store' takes back both ('sensitive' stands alone: it serves Always on too). Spec: private jobadabra-web
// docs/superpowers/specs/2026-12-30-server-store-design.md. Guard: test/unit/main/store-consent.test.js.
import * as hosted from './hosted-search.js';
import {isTwin} from './twin.js';

const ROUTE = '/api/store/consent';
/** The version of the approved words this app shows. A changed word is a new version. */
export const WORDS = {store: 1, sensitive: 2};
/** Whether the server store is switched on for this run: only JOBADABRA_SERVER_STORE=1 (`env`: the process's). */
export const storeOn = (env = process.env) => env.JOBADABRA_SERVER_STORE === '1';

const usable = () => storeOn() && !isTwin();   // a twin runs on a copy of the owner's folder: it records nothing for them
const kept = storage => ({yes: {}, owed: {}, ...storage.settings().storeConsent});
const keep = (storage, patch) => storage.saveSettings({storeConsent: {...kept(storage), ...patch}});
const without = (object, names) => Object.fromEntries(Object.entries(object).filter(([name]) => !names.includes(name)));
const both = kind => (kind === 'store' ? ['store', 'sensitive'] : [kind]);

/** Whether this computer holds a yes for the current words. No request. */
export function agreed(storage, kind) {
  const mine = kept(storage);
  return usable() && !mine.owed[kind] && mine.yes[kind]?.version === WORDS[kind];
}

/** A withdrawal the site has not confirmed is told again. -> whether nothing is owed any more. */
export async function repeatWithdrawn(storage, options = {}) {
  if (!usable()) return false;
  for (const kind of Object.keys(kept(storage).owed)) {
    const asked = kept(storage).owed[kind];
    if (!asked) continue;
    const told = await hosted.call(storage, ROUTE, {...options, method: 'DELETE', body: {kind}});
    if (told.ok && kept(storage).owed[kind] === asked) keep(storage, {owed: without(kept(storage).owed, both(kind))});   // this answer is for that withdrawal only
  }
  return !Object.keys(kept(storage).owed).length;
}

/** Asks the site what it holds. -> {store: {open, agreed}, sensitive: {open, agreed}}. `open`: the site takes a yes now, in these very words. No answer is "not open": nothing is asked on a guess. */
export async function consentState(storage, options = {}) {
  const closed = {store: {open: false, agreed: agreed(storage, 'store')}, sensitive: {open: false, agreed: agreed(storage, 'sensitive')}};
  if (!usable()) return closed;
  await repeatWithdrawn(storage, options);
  const got = await hosted.call(storage, ROUTE, options);
  if (!got.ok) return closed;
  const state = {};
  for (const [kind, version] of Object.entries(WORDS)) {
    const theirs = got[kind] || {}, open = theirs.open === true && theirs.version === version;
    if (open) keep(storage, {yes: theirs.agreed === true ? {...kept(storage).yes, [kind]: {version, at: theirs.agreedAt || ''}} : without(kept(storage).yes, [kind])});   // the site's record is the truth, also after a restore
    state[kind] = {open, agreed: agreed(storage, kind)};
  }
  return state;
}

/** Whether the site takes this yes now, in these words (asks it; false when switched off or it does not answer). */
export const open = async (storage, kind, options) => (await consentState(storage, options))[kind]?.open === true;

/** The person said yes to the words on screen. -> {ok: true} once the site kept it, else {ok: false, error}: then nothing counts here. */
export async function give(storage, kind, options = {}) {
  if (!usable() || !WORDS[kind]) return {ok: false, error: 'not available'};
  // A take-back of the store still on its way takes both at the site: a yes to the sensitive details given now would be undone there, so it waits.
  if (kind === 'sensitive' && kept(storage).owed.store) {
    await repeatWithdrawn(storage, options);
    if (kept(storage).owed.store) return {ok: false, error: 'not available'};
  }
  const sent = await hosted.call(storage, ROUTE, {...options, method: 'PUT', body: {kind, version: WORDS[kind]}});
  if (!sent.ok) return {ok: false, error: sent.error};
  keep(storage, {yes: {...kept(storage).yes, [kind]: {version: WORDS[kind], at: sent.agreedAt || ''}}, owed: without(kept(storage).owed, [kind])});
  return {ok: true};
}

/** Taken back: gone here at once, then told to the site (again later when it does not answer). -> {ok: true} when the site confirmed. */
export async function withdraw(storage, kind, options = {}) {
  if (!usable() || !WORDS[kind]) return {ok: false, error: 'not available'};
  const asked = Date.now();   // every kind it takes back is owed: else the site's record would bring the other one back on the next read
  keep(storage, {yes: without(kept(storage).yes, both(kind)), owed: {...kept(storage).owed, ...Object.fromEntries(both(kind).map(name => [name, asked]))}});
  return {ok: await repeatWithdrawn(storage, options)};
}
