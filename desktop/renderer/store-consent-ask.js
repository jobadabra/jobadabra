// The two server-store questions (the account's copy; sensitive details in it), asked in the shared consent window (consent-ask.js) and recorded by lib/store-consent.js. Nothing is shown while the site takes no
// yes (the store is off for everyone), and closing the window is no answer: nothing is recorded. Guard: test/unit/renderer/store-consent-ask.test.js.
import {askConsent} from './consent-ask.js';
import {SENSITIVE_WORDS, STORE_WORDS} from './store-consent-words.js';

async function asked(kind, words, {pilot = window.pilot, ask = askConsent} = {}) {
  if (!await pilot.storeConsentOpen(kind)) return false;
  if (await ask(words) !== true) return false;
  return (await pilot.storeConsentGive(kind))?.ok === true;
}

/** -> true only when they said yes and our site kept it. */
export const askStore = given => asked('store', STORE_WORDS, given);
/** The sensitive-details question, for the Profile check's "Store them too": askStore's rules, recorded as its own yes. */
export const askSensitive = given => asked('sensitive', SENSITIVE_WORDS, given);
