// An address another install of the person already uses (the site answers 'taken'): the app asks the site for a 6-digit code to that inbox by itself, remembers the choice the person made, and saves it when the code is entered in
// Settings → Notifications. The site's half: jobadabra-web api/pro-signin.js joinStart, joinVerify. Guard: test/journeys-email-join.js (run by test/unit/main/journeys.test.js).
// Why (13 Dec 2026, owner): one address is one account on the site, so a reinstall was refused its own address with no way on.
import {notificationFailure} from '../i18n/notification-notices.js';
import {call, save} from './notify-channel.js';
import {notificationLanguage} from './notification-language.js';
import {installNames} from './install-names.js';

const CODE_MS = 10 * 60 * 1000;   // how long the site accepts a code (jobadabra-web api/pro-signin.js CODE_MINUTES)
const WAITS_MS = 24 * 60 * 60 * 1000;   // how long the code field stays when nobody enters a code (a code itself lives 10 minutes; "Send a new code" makes another)
// The site's reasons in the person's words: {reason: [catalog key, English]}.
const WORDS = {
  sent: ['joinSent', 'Another install already uses that address, so we sent it a 6-digit code. Enter the code in Settings → Notifications.'],
  digits: ['joinDigits', 'Enter the 6 digits from the e-mail.'],
  wrong: ['joinWrong', 'That code is not right. Check the e-mail and try again.'],
  expired: ['joinExpired', 'That code is too old. Press "Send a new code".'],
  locked: ['joinLocked', 'Too many wrong codes today. Try again tomorrow.'],
  wait: ['joinWait', 'We sent several codes to that address today. Use the newest one, or try again tomorrow.'],
  not_sent: ['joinNotSent', 'Another install already uses that address, and the code could not be sent just now. Try again in a minute.'],
  devices: ['pro', 'That account is a Pro account; its address changes through Pro sign-in.'],
  other: ['pro', 'That account is a Pro account; its address changes through Pro sign-in.'],
};
const refuse = (reason, more = {}) => notificationFailure({ok: false, error: WORDS[reason][1], ...more}, WORDS[reason][0]);
const said = answer => (Object.hasOwn(WORDS, answer.error) ? refuse(answer.error) : answer);   // any other refusal (offline, no key) already has its words (notify-channel.js call)

const kept = storage => { const join = storage.settings().notifyJoin; return join?.email && Date.now() - Date.parse(join.at) < WAITS_MS ? join : null; };
/** The address a code is awaited for, '' when none. */
export const waitingFor = storage => kept(storage)?.email || '';

/** The account this computer is on, as the site says it: {ok: true, email ('' = none)}, or call's refusal when it does not answer. */
const accountThere = (storage, fetcher) => call(storage, 'GET', '/api/account/email', null, fetcher);
const isAt = (account, email) => !!account?.ok && String(account.email || '').toLowerCase() === email;

const askCode = (storage, email, fetcher) => call(storage, 'POST', '/api/account/email/join', {email, language: notificationLanguage(storage)}, fetcher);

/** Saves the choice like notify-channel.js save; a taken address asks for the code instead. -> save's answer, or {ok: false, error, join: <address>} when a code was sent. */
export async function saveOrJoin(storage, choice, fetcher = globalThis.fetch) {
  const result = await save(storage, choice, fetcher), email = String(choice.email || '').trim().toLowerCase();
  if (result.ok && email && kept(storage)) storage.saveSettings({notifyJoin: null});   // an address was saved: no code is awaited any more
  if (result.code !== 'taken') return result;
  const join = kept(storage);
  if (join?.email === email && Date.now() - Date.parse(join.at) < CODE_MS) {   // another switch of the same card: its code is still good, so no second mail (the site sends 5 a day)
    storage.saveSettings({notifyJoin: {...choice, email, at: join.at}});
    return refuse('sent', {join: email});
  }
  const asked = await askCode(storage, email, fetcher);
  if (!asked.ok) return Object.hasOwn(WORDS, asked.error) ? refuse(asked.error) : refuse('not_sent');
  storage.saveSettings({notifyJoin: {...choice, email, at: new Date().toISOString()}});
  return refuse('sent', {join: email});
}

/** A new code to the same address. -> {ok} or {ok: false, error: words}. */
export async function again(storage, fetcher = globalThis.fetch) {
  const join = kept(storage);
  if (!join) return refuse('expired');
  const asked = await askCode(storage, join.email, fetcher);
  if (!asked.ok) return said(asked);
  storage.saveSettings({notifyJoin: {...join, at: new Date().toISOString()}});
  return {ok: true};
}

/**
 * The code from the e-mail: the site adds this install to the address, then the choice the person made is saved. -> {ok} or {ok: false, error: words}; `turnOnAgain`: Always on ran here for another account and is off now.
 * When other installs use the address the site answers with them first and changes nothing: {ok: false, choose: {full, installs: [{id, profile, computer, lastSeen}]}}; the same code then goes again with `stop`, the ids
 * whose e-mails stop ([] = use both). Why (13 Dec 2026, owner): "unsubscribing from the previous email should be secure. The user should prove that he has access": a press alone, without the code, stops nobody.
 */
export async function enter(storage, code, fetcher = globalThis.fetch, {stop = null} = {}) {
  const join = kept(storage), digits = String(code || '').replace(/\D/g, '');
  if (!join) return refuse('expired');
  if (digits.length !== 6) return refuse('digits');
  const always = storage.settings().hostedSearch, wasOn = !!always?.on, used = wasOn || !!always?.copiedAt, before = used ? await accountThere(storage, fetcher) : null;
  if (used && !before.ok) return before;   // offline: nothing was sent and nothing changes
  // From a right code on this computer is on another account, and what Always on sends would go over that account's copy. So before the code goes out it is off here and no copy counts as ours; both come back only when
  // the site clearly says that nothing moved. Why (1 Jan 2027): the site can move the computer while its answer is lost, comes late or finds the app closed; Always on then wrote over the copy.
  const setAlways = patch => { if (used) storage.saveSettings({hostedSearch: {...always, ...patch}}); }, moving = {on: false, copiedAt: '', after: 0, hoursHeld: 0};
  setAlways(moving);
  let answer = await call(storage, 'POST', '/api/account/email/join/verify', {email: join.email, code: digits, ask: true, ...(Array.isArray(stop) ? {stop: stop.map(String)} : {}), ...await installNames(storage)}, fetcher);
  if (answer.choose) { setAlways({}); return {ok: false, error: '', choose: answer.choose}; }
  if (!answer.ok) {
    if (Object.hasOwn(WORDS, answer.error)) { setAlways({}); return said(answer); }
    if (!used || !isAt(await accountThere(storage, fetcher), join.email)) return {...said(answer), ...(wasOn ? {turnOnAgain: true} : {})};   // it may still be moving there: nothing is sent before the person is asked
    answer = {ok: true};   // it did move: only the answer was lost
  }
  const moved = used && !isAt(before, join.email);   // a second code for the account it is on already moves nothing
  if (!moved) setAlways({});
  const {at: _at, ...choice} = join;
  return {...await saveOrJoin(storage, choice, fetcher), ...(moved && wasOn ? {turnOnAgain: true} : {})};
}
