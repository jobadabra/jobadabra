// The person's yes to sending applications to our servers, asked and kept in both places: `settings.cloudConsent` here (lib/cloud-consent.js reads it) and the site's own record (GET, PUT and DELETE /api/ready/consent).
// Owner, 13 Dec 2026 (relayed): asked when Always on "on our servers" is turned on; who has it on already is asked once and keeps the search with a no ("Search stays on"); taken back or given later in Settings.
// Invariants: nothing is asked while the site says the cloud is closed (`open: false`, the owner's switch), or when its words are another version than this app's; the site keeps the yes before this computer counts it, so the two
// never disagree towards sending; a no is kept too, so nobody is asked twice. Guard: test/unit/main/cloud-consent-site.test.js.
import {CONSENT_VERSION, cloudYes} from './cloud-consent.js';
import * as hosted from './hosted-search.js';

const ROUTE = '/api/ready/consent';
const keep = (storage, given) => storage.saveSettings({cloudConsent: {version: CONSENT_VERSION, ...given}});
const answered = storage => storage.settings().cloudConsent?.version === CONSENT_VERSION;

/** -> {open, agreed, answered}: whether the question can be asked now, and what the person said to the current words. No answer from the site is "not open": nothing is asked on a guess. */
export async function consentState(storage, options = {}) {
  const got = await hosted.call(storage, ROUTE, options);
  return {open: got.ok && got.open === true && got.version === CONSENT_VERSION, agreed: cloudYes(storage), answered: answered(storage)};
}

/** The version to ask for before Always on turns on, or 0 when there is nothing to ask: already on (asked once at start instead), already agreed, or the cloud is closed. */
export async function askFirst(storage, options = {}) {
  if (hosted.state(storage).on || cloudYes(storage)) return 0;
  return (await consentState(storage, options)).open ? CONSENT_VERSION : 0;
}

/** The person's answer. Yes: kept on the site first, then here. No: the site's yes is taken back (its copies go with it) and the no is kept here. -> {ok} or {ok: false, error}. */
export async function answer(storage, yes, options = {}) {
  if (!yes) {
    const had = cloudYes(storage);
    keep(storage, {no: new Date().toISOString()});   // first here: nothing is sent from now on, whatever the site answers
    return had ? hosted.call(storage, ROUTE, {method: 'DELETE', ...options}) : {ok: true};
  }
  const kept = await hosted.call(storage, ROUTE, {method: 'PUT', body: {version: CONSENT_VERSION}, ...options});
  if (!kept.ok) return kept;
  keep(storage, {at: kept.agreedAt || new Date().toISOString()});
  return {ok: true};
}
