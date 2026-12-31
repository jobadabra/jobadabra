// Which server-store question is due, and that it was asked: the copy once, then each paired iPhone once (lib/store-consent.js keeps the answers). Off with the store: nothing is due and nothing is requested.
// Invariants: nothing is due while the site takes no yes; a question once shown is never due again, whatever the answer (Settings asks again by the person's own press). Guard: test/unit/main/store-ask.test.js.
import * as storeConsent from './store-consent.js';

/** The version of the phone question's words (renderer/store-consent-words.js): what a phone was asked with is kept, so changed words are asked again. */
export const PHONE_WORDS_VERSION = 1;
const under = id => `${PHONE_WORDS_VERSION}:${id}`;
const asked = storage => ({copy: false, phones: [], reads: [], ...storage.settings().storeAsked});

/** `phones`: this computer's, [{id}]. -> {question: 'copy'} | {question: 'phone', id} | null. */
export async function due(storage, phones = [], {state = storeConsent.consentState} = {}) {
  if (!storeConsent.storeOn()) return null;
  const now = await state(storage);
  if (!now.open) return null;
  if (!now.agreed) return asked(storage).copy ? null : {question: 'copy'};
  const next = phones.find(phone => !asked(storage).phones.includes(under(phone.id)));
  return next ? {question: 'phone', id: next.id} : null;
}

/** The window is about to show it. */
export function shown(storage, {question, id}) {
  const mine = asked(storage);
  storage.saveSettings({storeAsked: question === 'copy' ? {...mine, copy: true} : {...mine, phones: [...new Set([...mine.phones, under(id)])]}});
}

// Which phones may read the copy, as far as this computer knows: our site has no way to be asked, so this is the last yes or no it confirmed. Cleared with the yes (lib/store-consent.js).
/** The site confirmed `allow` for this phone. It was answered, so it is not asked about again. */
export function setReads(storage, id, allow) {
  shown(storage, {question: 'phone', id});
  const mine = asked(storage), others = mine.reads.filter(one => one !== id);
  storage.saveSettings({storeAsked: {...mine, reads: allow ? [...others, id] : others}});
}

/** -> true | false for one phone, or null where the line says nothing: no yes to the copy, or another computer writes it or took it over (only the writer may change this). */
export function reads(storage, id) {
  if (!storeConsent.agreed(storage) || ['taken', 'not trusted', 'restarted'].includes(storage.settings().storeStopped)) return null;
  return asked(storage).reads.includes(id);
}
