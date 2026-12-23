// The person's yes to sending applications to our servers, asked and kept in both places: `settings.cloudConsent` here (lib/cloud-consent.js reads it) and the site's own record (GET, PUT and DELETE /api/ready/consent).
// Owner, 13 Dec 2026 (relayed): asked when Always on "on our servers" is turned on; who has it on already is asked once and keeps the search with a no ("Search stays on"); taken back or given later in Settings.
// Invariants: nothing is asked while the site says the cloud is closed (`open: false`, the owner's switch), or when its words are another version than this app's; the site keeps the yes before this computer counts it, so the two
// never disagree towards sending; a no counts here at once and is told to the site until it confirms; it is kept, so nobody is asked twice. Guard: test/unit/main/cloud-consent-site.test.js.
import {CONSENT_VERSION, COPY_VERSION, cloudYes} from './cloud-consent.js';
import * as hosted from './hosted-search.js';
import {heldFormsOn} from './ready-site.js';

const ROUTE = '/api/ready/consent';
const keep = (storage, given) => storage.saveSettings({cloudConsent: {version: CONSENT_VERSION, ...given}});
const answered = storage => storage.settings().cloudConsent?.version === CONSENT_VERSION;

// The 7 more days for a filled form (its own yes, agreed with the site's side 23 Dec 2026: GET's `copy` {open, version, answer}). Never open while held forms are off here or closed on the site.
const copyOf = (storage, got) => {
  const open = heldFormsOn() && got.ok === true && got.open === true && got.copy?.open === true && got.copy.version === COPY_VERSION, mine = storage.settings().heldCopy;
  return {open, answered: mine?.version === COPY_VERSION || (open && ['yes', 'no'].includes(got.copy.answer))};
};
const keepCopy = (storage, answer) => storage.saveSettings({heldCopy: {version: COPY_VERSION, answer, at: new Date().toISOString()}});

/** `refused`: why our servers would not take a scheduled run now ('' = they would): 'pro' | 'credit' | 'day' | 'all' | 'off' | 'consent' | 'named' (they take only a job the person names, so no schedule runs there: lib/cloud-runs.js cloudOnly), 'unknown' when they did not answer.
 * Why (13 Dec 2026): Schedules promised "your Mac can be off" to a person on the Free plan, and only the hand-over at quit found out.
 * `auto`: whether our servers also send Full automation applications for this install.
 * -> {open, auto, agreed, answered, owed, refused, copy: {open, answered}}: whether the question can be asked now, what the person said to the current words, and whether the site still has to confirm a no. No answer from the site is "not open": nothing is asked on a guess. */
export async function consentState(storage, options = {}) {
  const got = await hosted.call(storage, ROUTE, options);
  if (got.ok) storage.saveSettings({cloudOnly: got.only === true, cloudOne: {one: got.one === true, filled: got.filled === true}});
  return {auto: got.ok && got.auto === true, open: got.ok && got.open === true && got.version === CONSENT_VERSION, agreed: cloudYes(storage), refused: !got.ok ? 'unknown' : got.open === true ? String(got.refused || (got.only === true ? 'named' : '')) : 'off', answered: answered(storage), owed: owesNo(storage), copy: copyOf(storage, got)};
}

/** What to ask before Always on turns on: {version, copy}. version 0 = nothing: already on (asked once at start instead), already agreed, or the cloud is closed. copy: the question also says the 7 more days. */
export async function askFirst(storage, options = {}) {
  if (hosted.state(storage).on || cloudYes(storage)) return {version: 0, copy: false};
  const {open, copy} = await consentState(storage, options);
  return {version: open ? CONSENT_VERSION : 0, copy: open && copy.open};
}

/** Whether the site has not confirmed the person's no yet. */
export const owesNo = storage => storage.settings().cloudConsent?.owed === true;
/** A no the site has not confirmed yet (`owed`: no network, a failed answer) is told again, so its yes never outlives the person's; lib/cloud-runs-wire.js does this every minute, results first (the site deletes its copies). Nothing owed: no request. -> the site's answer, or {ok: true}. */
export async function repeatNo(storage, options = {}) {
  if (!owesNo(storage)) return {ok: true};
  const sent = storage.settings().cloudConsent.no, told = await hosted.call(storage, ROUTE, {method: 'DELETE', ...options});
  const {owed: _told, ...rest} = storage.settings().cloudConsent || {};
  if (told.ok && owesNo(storage) && rest.no === sent) storage.saveSettings({cloudConsent: rest});   // this answer is for that no only: after a newer yes or no it says nothing
  return told;
}

/** The person's answer. Yes: kept on the site first, then here. No: the site's yes is taken back (its copies go with it) and the no is kept here. `copy`: the words they read also said the 7 more days, so this yes holds for them too. -> {ok} or {ok: false, error}. */
export async function answer(storage, yes, {copy = false, ...options} = {}) {
  if (!yes) {
    const owed = cloudYes(storage) || owesNo(storage);
    storage.saveSettings({heldCopy: null});   // the 7 days end with it, there too
    keep(storage, {no: new Date().toISOString(), ...(owed ? {owed: true} : {})});   // first here: nothing is sent from now on, whatever the site answers
    return owed ? repeatNo(storage, options) : {ok: true};
  }
  const kept = await hosted.call(storage, ROUTE, {method: 'PUT', body: {version: CONSENT_VERSION, ...(copy ? {copy: 'yes', copyVersion: COPY_VERSION} : {})}, ...options});
  if (!kept.ok) return kept;
  keep(storage, {at: kept.agreedAt || new Date().toISOString()});
  if (copy) keepCopy(storage, 'yes');
  return {ok: true};
}

/** The answer to the one question about 7 more days, from a person who agreed before. Yes counts only once the site kept it. Anything else is kept here, so it is asked once: with no yes the site deletes after 24 hours, reached or not. -> {ok} or {ok: false, error}. */
export async function answerCopy(storage, yes, options = {}) {
  if (!yes) keepCopy(storage, 'no');
  const told = await hosted.call(storage, ROUTE, {method: 'PUT', body: {copy: yes ? 'yes' : 'no', copyVersion: COPY_VERSION}, ...options});
  if (yes && told.ok) keepCopy(storage, 'yes');
  return yes && !told.ok ? told : {ok: true};
}
