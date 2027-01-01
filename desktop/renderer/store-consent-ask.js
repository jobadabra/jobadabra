// The server-store questions (the account's copy; letting one phone read it), asked in the shared consent window (consent-ask.js) and recorded through storeConsentOpen/storeConsentGive (lib/store-consent.js). They are opened by store-ask-once.js, and the first also by "Keep a copy" in Settings (pages/store-kept.js). Nothing is shown while the site takes no
// yes (the store is off for everyone), and closing the window is no answer: nothing is recorded. Guard: test/unit/renderer/store-consent-ask.test.js.
import {date} from '../i18n/format.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {askConsent} from './consent-ask.js';
import {PHONE_COPY_WORDS, PHONE_MOVED_WORDS, STORE_WORDS} from './store-consent-words.js';

let said = () => {};
/** The app's pop-up for a kept Allow (handed in by app.js through store-ask-once.js bindStoreToast). */
export const bindWaiting = show => { said = show; };

/** Asks once. -> true only when they said yes and our site kept it; then it dispatches 'store-consent-changed', on which that card is read again. */
export async function askStore({pilot = window.pilot, ask = askConsent, announce = () => window.dispatchEvent(new Event('store-consent-changed'))} = {}) {
  if (!await pilot.storeConsentOpen()) return false;
  if (await ask(STORE_WORDS) !== true) return false;
  if ((await pilot.storeConsentGive())?.ok !== true) return false;
  announce();
  return true;
}

/** For one phone of this computer: -> true when they pressed Allow and our site kept it; 'failed' when they pressed it and it was not kept (to be asked again); else false. Nothing is shown while the site takes no yes: then `closed`. */
export async function askPhoneCopy(id, {pilot = window.pilot, ask = askConsent, closed = false, waits = said} = {}) {
  if (!await pilot.storeConsentOpen()) return closed;
  // Which phone, in the list's own words: two entries can be the same model (1 Jan 2027).
  const state = await pilot.phoneState?.().catch(() => null), phone = state?.phones?.find(one => one.id === id), words = state?.moved ? PHONE_MOVED_WORDS : PHONE_COPY_WORDS;
  if (await ask(phone ? {...words, lines: [`${phone.name} · ${t('pagesPhone.connected', {day: date(phone.allowed, {day: 'numeric', month: 'short'})})}`]} : words) !== true) return false;
  const done = await pilot.phoneStoreAccess(id, true).catch(() => null);
  if (done?.waiting) waits({title: t('pagesPhone.readsWaiting')});   // an immediate sign: the row says the same
  return done?.ok === true ? true : 'failed';
}

/** The same question from inside an open dialog (the list of phones): that one is closed first, since the consent window opens over none (consent-ask.js), and `reopen` brings it back. */
export async function askPhoneCopyFrom(dialog, id, reopen, options) {
  dialog.close();
  try { return await askPhoneCopy(id, {closed: 'failed', ...options}); } finally { await reopen(); }   // their own press: a site that cannot be reached is said
}
