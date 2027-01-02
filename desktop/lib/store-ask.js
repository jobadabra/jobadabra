// Which server-store question is due, and that it was asked: the copy once, then each paired iPhone once (lib/store-consent.js keeps the answers). Off with the store: nothing is due and nothing is requested.
// Invariants: nothing is due while the site takes no yes; a question once shown is never due again, whatever the answer (Settings asks again by the person's own press). Guard: test/unit/main/store-ask.test.js.
import * as storeConsent from './store-consent.js';

/** The version of the phone question's words (renderer/store-consent-words.js): what a phone was asked with is kept, so changed words are asked again. */
export const PHONE_WORDS_VERSION = 1;
export const PHONE_MOVED_WORDS_VERSION = 2;   // the words once the data is on our servers: a phone asked before the move is asked once more, in these
const under = (storage, id) => `${storage.settings().store === 'server' ? PHONE_MOVED_WORDS_VERSION : PHONE_WORDS_VERSION}:${id}`;
const asked = storage => ({copy: false, phones: [], reads: [], no: [], unsure: [], waiting: [], leaving: [], ...storage.settings().storeAsked});
/** Answered once before this computer changed accounts (lib/account-move.js): what our site allows it there is not known here. */
const movedWith = (storage, id) => !!storage.settings().storePhonesMoved?.includes(id);

/** `phones`: this computer's, [{id}]. -> {question: 'copy'} | {question: 'phone', id} | null. */
export async function due(storage, phones = [], {state = storeConsent.consentState} = {}) {
  if (!storeConsent.storeOn()) return null;
  const now = await state(storage);
  if (!now.open) return null;
  if (!now.agreed) return asked(storage).copy ? null : {question: 'copy'};
  const next = phones.find(phone => !asked(storage).phones.includes(under(storage, phone.id)));
  return next ? {question: 'phone', id: next.id} : null;
}

const everAsked = (mine, id) => mine.phones.some(one => one.slice(one.indexOf(':') + 1) === id);
const without = (list, id) => list.filter(one => one !== id);

/** The window is about to show it. A phone asked for the first time has never been allowed: that is on record (`no`) until an Allow. */
export function shown(storage, {question, id}) {
  if (question === 'phone') dropStaleWaiting(storage);   // before the words that hold now are recorded: after it an older yes could not be told from a new one
  const mine = asked(storage);
  if (question === 'copy') return storage.saveSettings({storeAsked: {...mine, copy: true}});
  const first = !everAsked(mine, id) && !mine.reads.includes(id) && !mine.unsure.includes(id) && !movedWith(storage, id);
  storage.saveSettings({storeAsked: {...mine, phones: [...new Set([...mine.phones, under(storage, id)])], no: first ? [...without(mine.no, id), id] : mine.no}});
}

// Which phones may read the copy, as far as this computer knows: our site has no way to be asked, so this is the last yes (`reads`) or no (`no`) on record. Cleared with the yes (lib/store-consent.js).
// With neither, "off" is claimed only for a phone nothing was ever answered for (Bug fixes' probes, 1 Jan 2027).
/** The site confirmed `allow` for this phone. It was answered, so it is not asked about again. */
export function setReads(storage, id, allow) {
  shown(storage, {question: 'phone', id});
  const mine = asked(storage), reads = without(mine.reads, id), no = without(mine.no, id);
  storage.saveSettings({storeAsked: {...mine, reads: allow ? [...reads, id] : reads, no: allow ? no : [...no, id], unsure: without(mine.unsure, id), waiting: without(mine.waiting, id), leaving: without(mine.leaving, id)}});
}

/** The person pressed Allow before our servers hold anything from this computer: kept, and sent after the first round (lib/phone-link.js sendWaiting). Asked, so the question does not come again. */
export function setWaiting(storage, id) {
  shown(storage, {question: 'phone', id});
  const mine = asked(storage);
  storage.saveSettings({storeAsked: {...mine, no: without(mine.no, id), unsure: without(mine.unsure, id), waiting: [...without(mine.waiting, id), id], leaving: without(mine.leaving, id)}});
}
/** "Turn off" that our site has not taken yet: kept and sent before anything else. The phone stays on record as it was, since it may still read. */
export function setLeaving(storage, id) {
  const mine = asked(storage);
  storage.saveSettings({storeAsked: {...mine, waiting: without(mine.waiting, id), leaving: [...without(mine.leaving, id), id]}});
}
/** The phones whose kept "Turn off" our site has not taken yet -> their ids, from settings (none: []). */
export const leaving = storage => asked(storage).leaving;
/** The phones whose kept Allow has not reached our site yet. */
export const waiting = storage => asked(storage).waiting;
/** Drops each kept Allow whose phone was never asked in the words that hold now: after a move a yes to the words about a copy is not sent, and the question comes again. Nothing else changes. */
export function dropStaleWaiting(storage) {
  if (storage.settings().store !== 'server') return;   // after Move back the wider yes still covers the copy
  for (const id of asked(storage).waiting) if (!asked(storage).phones.includes(under(storage, id))) dropWaiting(storage, id);
}
/** Our site said a clear "no" to a kept Allow: it is not sent again, and the phone is on record as not allowed. */
export function dropWaiting(storage, id) {
  const mine = asked(storage);
  storage.saveSettings({storeAsked: {...mine, waiting: without(mine.waiting, id), no: [...without(mine.no, id), id]}});
}

/** A yes for this phone is on its way, and until the site answers it may or may not hold: neither "on" nor "off" is on record. */
// Not "asked": a yes that did not get through is asked again at the next start (renderer/store-ask-once.js).
export function setUnknown(storage, id) {
  const mine = asked(storage);
  storage.saveSettings({storeAsked: {...mine, no: without(mine.no, id), unsure: [...without(mine.unsure, id), id], leaving: without(mine.leaving, id)}});
}

/** The site said a clear "no" to the yes `setUnknown` announced: nothing changed there, so this phone's mark goes back. Only this phone's, on what is on record now: the rest may have changed meanwhile. */
export function setRefused(storage, id, before) {
  const mine = asked(storage);
  if (before?.unsure?.includes(id) || !mine.unsure.includes(id)) return;   // not known before the press either, or forgotten or answered while it ran
  storage.saveSettings({storeAsked: {...mine, unsure: without(mine.unsure, id), no: before?.no?.includes(id) ? [...mine.no, id] : mine.no}});
}

/** -> true | false | 'waiting' (allowed here, not yet sent) | 'unknown' (no confirmed answer on record: an earlier version's Allow, an answer that got lost, or another account since) for one phone, or null where the line says nothing: no yes to the copy, or another computer writes it or took it over (only the writer may change this). */
export function reads(storage, id) {
  if (!storeConsent.agreed(storage) || ['taken', 'not trusted', 'restarted'].includes(storage.settings().storeStopped)) return null;
  const mine = asked(storage);
  if (mine.reads.includes(id)) return true;
  if (mine.waiting.includes(id)) return 'waiting';
  return !mine.no.includes(id) && (everAsked(mine, id) || mine.unsure.includes(id) || movedWith(storage, id)) ? 'unknown' : false;
}
