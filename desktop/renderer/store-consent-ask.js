// The one server-store question (the account's copy), asked in the shared consent window (consent-ask.js) and recorded by lib/store-consent.js. Nothing is shown while the site takes no
// yes (the store is off for everyone), and closing the window is no answer: nothing is recorded. Guard: test/unit/renderer/store-consent-ask.test.js.
import {askConsent} from './consent-ask.js';
import {STORE_WORDS} from './store-consent-words.js';

/** Asks once. -> true only when they said yes and our site kept it; then the window hears 'store-consent-changed' (the card in Settings shows it at once). */
export async function askStore({pilot = window.pilot, ask = askConsent, announce = () => window.dispatchEvent(new Event('store-consent-changed'))} = {}) {
  if (!await pilot.storeConsentOpen()) return false;
  if (await ask(STORE_WORDS) !== true) return false;
  if ((await pilot.storeConsentGive())?.ok !== true) return false;
  announce();
  return true;
}
