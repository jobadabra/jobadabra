// The server-store questions (the account's copy; letting one phone read it), asked in the shared consent window (consent-ask.js) and recorded through storeConsentOpen/storeConsentGive (lib/store-consent.js). They are opened by store-ask-once.js, and the first also by "Keep a copy" in Settings (pages/store-kept.js). Nothing is shown while the site takes no
// yes (the store is off for everyone), and closing the window is no answer: nothing is recorded. Guard: test/unit/renderer/store-consent-ask.test.js.
import {askConsent} from './consent-ask.js';
import {PHONE_COPY_WORDS, STORE_WORDS} from './store-consent-words.js';

/** Asks once. -> true only when they said yes and our site kept it; then it dispatches 'store-consent-changed', on which that card is read again. */
export async function askStore({pilot = window.pilot, ask = askConsent, announce = () => window.dispatchEvent(new Event('store-consent-changed'))} = {}) {
  if (!await pilot.storeConsentOpen()) return false;
  if (await ask(STORE_WORDS) !== true) return false;
  if ((await pilot.storeConsentGive())?.ok !== true) return false;
  announce();
  return true;
}

/** For one phone of this computer: -> true when they pressed Allow and our site kept it; 'failed' when they pressed it and it was not kept (to be asked again); else false. Nothing is shown while the site takes no yes: then `closed`. */
export async function askPhoneCopy(id, {pilot = window.pilot, ask = askConsent, closed = false} = {}) {
  if (!await pilot.storeConsentOpen()) return closed;
  if (await ask(PHONE_COPY_WORDS) !== true) return false;
  return (await pilot.phoneStoreAccess(id, true).catch(() => null))?.ok === true ? true : 'failed';
}

/** The same question from inside an open dialog (the list of phones): that one is closed first, since the consent window opens over none (consent-ask.js), and `reopen` brings it back. */
export async function askPhoneCopyFrom(dialog, id, reopen, options) {
  dialog.close();
  try { return await askPhoneCopy(id, {closed: 'failed', ...options}); } finally { await reopen(); }   // their own press: a site that cannot be reached is said
}
