// The link to a form kept open on our server, in the person's own Telegram chat too: the switch under "An application needs you" (renderer/pages/mail-switches.js) and what it hands to our site (jobadabra-web shared/phone-telegram.js).
// Owner, 24 Dec 2026 (relayed by coordinator 27): "Yes, use this text" to the question asked first. Our server needs the bot's key and the chat number to write while this computer is off; until now the key never left it for us.
// Invariants: nothing is sent before the person's own yes to the current words, and only while the site offers it; the key is only ever in that one request's body, never in a log, a setting or an answer; it is taken back when
//   the switch, Telegram, the row's e-mail or Always on goes off, and a taking back the site has not confirmed is owed: asked again every 5 minutes, also after a restart. Guard: test/unit/main/phone-telegram.test.js.
import {channelsOf, telegramReady} from './notify-channel.js';
import * as hosted from './hosted-search.js';
import {log as appLog} from './log.js';

const ROUTE = '/api/hosted/phone-telegram';
export const ROW = 'app-needs-you', WORDS_VERSION = 1, EVERY_MS = 5 * 60 * 1000;   // new words that say more need a new number here and at the site: everybody is asked again
const kept = storage => storage.settings().phoneTelegram || {};
const isPrivate = chat => /^[1-9]\d*$/.test(String(chat ?? ''));   // a group's number is negative: others there would get the link

/** The person said yes to these words and has not taken it back. */
export const isOn = storage => kept(storage).agreed === WORDS_VERSION;
/** Our server may hold the key: after a yes to any words, or a taking back it has not confirmed. */
export const mayHold = storage => !!(kept(storage).agreed || kept(storage).owed);

/** Telegram and e-mail are both ways to tell this person, Always on runs on our servers, and the row's own switch is not off. */
function possible(storage) {
  const by = channelsOf(storage), row = (storage.settings().mailRows || []).find(entry => entry.id === ROW);
  return hosted.state(storage).on && by.includes('email') && by.includes('telegram') && telegramReady(storage) && isPrivate(storage.settings().telegramChatId) && row?.choice !== 'off';
}

/** What the row's view gets: {telegram: {on}} where the site offers it (`row.telegram`) and it can work for this person, else nothing. */
export const viewOf = (storage, row) => (row.id === ROW && row.phone === true && row.telegram === true && row.confirm !== true && possible(storage) ? {telegram: {on: isOn(storage)}} : {});

// One change at a time: a quick on and off end as the last press said, here and at the site.
let last = Promise.resolve();
const queued = job => { const run = last.then(job); last = run.catch(() => {}); return run; };

/** The person's yes: the site keeps the key first, then it is on here. `offered()` -> whether the site offers it now, asked before the key leaves. -> {ok} or {ok: false}. */
export const turnOn = (storage, offered, {call = hosted.call} = {}) => queued(async () => {
  if (!possible(storage) || !await offered()) return {ok: false};
  storage.saveSettings({phoneTelegram: {owed: true}});   // until it is done: an app that ends here takes back what may have arrived
  const done = await call(storage, ROUTE, {method: 'PUT', body: {token: storage.secret('TELEGRAM_BOT_TOKEN'), chat: String(storage.settings().telegramChatId), agreed: WORDS_VERSION}});
  appLog('notify', 'form link in Telegram: turned on', {ok: !!done.ok, status: done.status || 0});
  if (done.ok) storage.saveSettings({phoneTelegram: {agreed: WORDS_VERSION, at: new Date().toISOString()}}); else await takeBack(storage, call);
  return {ok: !!done.ok};
});

async function takeBack(storage, call) {
  const done = await call(storage, ROUTE, {method: 'DELETE'}), gone = done.ok || done.status === 401;   // 401: no account there, so nothing is held
  appLog('notify', 'form link in Telegram: key deleted at our server', {ok: gone, status: done.status || 0});
  if (gone) storage.saveSettings({phoneTelegram: null});
  return gone;
}

async function end(storage, call) {
  if (!mayHold(storage)) return {ok: true};
  storage.saveSettings({phoneTelegram: {owed: true}});
  await takeBack(storage, call);
  return {ok: true};
}

/** Off: here at once, then at the site. Nothing was ever handed over: no request. Never refuses what the person does. -> {ok: true} */
export const turnOff = (storage, {call = hosted.call} = {}) => queued(() => end(storage, call));

/** After anything that may have ended it (a channel, the row, Always on): what can no longer work is taken back, and what is owed is asked again. Judged in its turn, not when asked: during a "yes" still on its way it would see only what is owed, and undo it. */
export const settle = (storage, {call = hosted.call} = {}) => queued(async () => (hosted.state(storage).ask || (isOn(storage) && possible(storage)) ? {ok: true} : end(storage, call)));

/** At start and every 5 minutes. A twin's writes are refused by hosted.call. */
export function keepSettled(storage, {setTimer = setInterval, options} = {}) {
  const look = () => settle(storage, options).catch(() => {});
  look();
  setTimer(look, EVERY_MS).unref?.();
}
