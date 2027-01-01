// An address another install of the person already uses (the site answers 'taken'): the app asks the site for a 6-digit code to that inbox by itself, remembers the choice the person made, and saves it when the code is entered in
// Settings → Notifications. The site's half: jobadabra-web api/pro-signin.js joinStart, joinVerify. Guard: test/journeys-email-join.js (run by test/unit/main/journeys.test.js).
// Why (13 Dec 2026, owner): one address is one account on the site, so a reinstall was refused its own address with no way on.
import {notificationFailure} from '../i18n/notification-notices.js';
import * as account from './account-move.js';
import {askAfterImport} from './hosted-search.js';
import {call, save} from './notify-channel.js';
import {concerned, repeatWithdrawn} from './store-consent.js';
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

// The account this computer is on, as the site says it: {ok: true, email ('' = none)}, or call's refusal when it does not answer.
const accountThere = (storage, fetcher) => call(storage, 'GET', '/api/account/email', null, fetcher);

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

const unreachable = () => notificationFailure({ok: false, error: 'The website could not be reached. Try again when you are online.'}, 'unreachable');

// A delete still owed to the account this computer would leave: done first. -> null, or why the code is not sent.
async function owedDelete() {
  const gone = await account.finishDelete();
  if (gone.ok) return null;
  return gone.status || gone.partly ? notificationFailure({ok: false, error: 'The website did not accept it.'}, 'notAccepted')
    : unreachable();
}

// What Always on sends or deletes must not reach the other account's copy (lib/account-move.js), so the site says first which account this is. `to`: the code's address.
// -> {moves: the code would move this computer, from: the account it is on, there: an earlier code already did, stop: the answer instead of sending the code}
async function beforeCode(storage, ask, to, fetcher) {
  if (!await askAfterImport(storage, {fetcher})) return {moves: false, stop: unreachable()};   // since an import nobody knows whether Always on runs here, or a delete is owed: first that
  const always = storage.settings().hostedSearch;
  if (account.unsure(storage) && await account.settle(storage, ask) === 'moved') return {moves: true, there: true};
  if (!always?.on && !always?.copiedAt && !always?.deleteOwed && !concerned(storage) && !storage.settings().accountLeft) return {moves: false};   // a delete left behind counts: coming back to its account must be seen
  const here = await ask();
  if (!here.ok) return {moves: false, stop: here};   // offline: nothing was sent and nothing changes
  if (String(here.email || '').toLowerCase() === to) return {moves: false};   // a second code for the account it is on already moves nothing
  return {moves: true, from: here.email, stop: always?.deleteOwed ? await owedDelete() : concerned(storage) && !await repeatWithdrawn(storage, {fetcher}) ? unreachable() : null};
}

// Sends the code. -> null once this computer is on the account, or the answer for the person. `open`: an earlier code's answer is still missing, so this one's refusal settles nothing.
async function sendCode(storage, ask, {moves, open, send}) {
  const answer = await send();
  if (answer.choose || (!answer.ok && Object.hasOwn(WORDS, answer.error))) {   // a clear answer: nothing moved by this code
    if (!open) account.settled(storage);
    return answer.choose ? {ok: false, error: '', choose: answer.choose} : said(answer);
  }
  if (answer.ok) { if (moves) account.moved(storage); return null; }
  return moves && await account.settle(storage, ask) === 'moved' ? null : said(answer);   // lost: it stays open until the site says which account this is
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
  const ask = () => accountThere(storage, fetcher), wanted = () => { const always = storage.settings().hostedSearch; return !!always?.on && !always.deleteOwed; }, open = account.unsure(storage);
  let wasOn = wanted();
  const {moves, there, from, stop: instead} = await beforeCode(storage, ask, join.email, fetcher);
  if (instead) return instead;
  if (!there) {
    if (moves) account.began(storage, join.email, from);
    if (moves && !await account.landed(storage)) {   // an upload hangs: nothing was sent, so nothing moved
      if (!open) account.settled(storage);
      return unreachable();
    }
    if (moves) wasOn = wanted();   // a "Turn off" may just have ended
    const body = {email: join.email, code: digits, ask: true, ...(Array.isArray(stop) ? {stop: stop.map(String)} : {}), ...await installNames(storage)};
    const refused = await sendCode(storage, ask, {moves, open, send: () => call(storage, 'POST', '/api/account/email/join/verify', body, fetcher)});
    if (refused) return refused;
  }
  const {at: _at, ...choice} = join;
  return {...await saveOrJoin(storage, choice, fetcher), ...(moves && wasOn ? {turnOnAgain: true} : {})};
}
