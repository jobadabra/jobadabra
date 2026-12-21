// The one daily message (owner, 13 Dec 2026: "One a day, joined"): the app writes what waits for the person (lib/daily-parts.js). For e-mail it hands the list to our site, which sends it at 10:00 even with this computer off
// (jobadabra-web api/daily.js); for Telegram the app sends it itself, only while it is open, because no person's bot token is ever on our site.
// Invariants: an old e-mail or Telegram message stops only once its channel joined (`joins`), so nothing is lost while the site cannot be reached; the list of a person without e-mail never leaves this computer; nothing waits and nothing new = nothing sent;
// the mark of what was said moves only after a real send; one a day, every second day after 3 days away, weekly after 7 (as the site); never from a twin, the demo, a test or CI (lib/cloud-on.js realInstall).
// Settings: `dailyMessage` {joins: {email, telegram}, cameAt, emailAt, botAt, botKeys, sent: [{id, at}], few: {run, count, at}, handed: {at, sign}}. Guard: test/unit/main/daily-message.test.js.
import {createHash} from 'node:crypto';
import {dailyText} from '../i18n/daily-message.js';
import {log as appLog} from './log.js';
import {notificationLanguage} from './notification-language.js';
import {companyName, shortTitle} from './tg-text.js';

const HOUR_MS = 3600 * 1000, DAY = 24 * HOUR_MS;
export const HOUR = 10, UNTIL = 21;   // Telegram: from 10:00; a computer that was off then says it at its next start the same day, not at night
export const EVERY_MS = HOUR_MS;      // how old the list at the site may get; it is made anew shortly before 10:00 too
const KEEP_SENT = 60;

/** The record kept in `settings.dailyMessage`, with an empty value for each part not written yet. */
export const bookOf = storage => ({joins: {}, cameAt: '', emailAt: '', botAt: '', botKeys: [], sent: [], few: null, handed: null, ...storage.settings()?.dailyMessage});
const write = (storage, patch) => storage.saveSettings({dailyMessage: {...bookOf(storage), ...patch}});

/** Whether this channel ('email' | 'telegram') has the daily message, so the older messages that are in it are not sent one by one. */
export const joins = (storage, channel) => bookOf(storage).joins[channel] === true;
/** The engine's env: which channels have new matches in the daily message (src/notify.py daily()); {} when none. */
export const dailyEnv = storage => { const on = ['email', 'telegram'].filter(channel => joins(storage, channel)); return on.length ? {JOBADABRA_DAILY: on.join(',')} : {}; };

/** An application the app sent for the person (a press the site confirmed): one line of the next message. Each once. */
export function noteSent(storage, id, now = Date.now()) {
  const {sent} = bookOf(storage);
  if (id && !sent.some(each => each.id === id)) write(storage, {sent: [...sent, {id, at: now}].slice(-KEEP_SENT)});
}
/** A check that found few new jobs (lib/few-jobs.js, at most weekly). */
export const noteFew = (storage, {runId, counts}, now = Date.now()) => write(storage, {few: {run: runId, count: counts[0], at: now}});
/** The person used the app's window: the message comes daily again. Written at most once an hour. */
export function cameBack(storage, now = Date.now()) {
  if (now - (Date.parse(bookOf(storage).cameAt) || 0) >= HOUR_MS) write(storage, {cameAt: new Date(now).toISOString()});
}

let current = null;
/** Keeps the app's one daily message (lib/daily-wire.js), for dailyChoiceSaved. */
export const keepDaily = made => { current = made; };
/** The person saved how they want to be told: e-mail switched off takes the list back now, not at the next look. */
export const dailyChoiceSaved = () => current?.leave().catch(() => {});

const dayOf = ms => { const at = new Date(ms); return Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / DAY; };   // the person's own calendar day
/** Whether the Telegram message may go now; the site's own rule (shared/daily-mail.js dueNow, gapDays). Pure. */
export function botDue({now, cameAt, botAt, cadence}) {
  const here = new Date(now), away = cameAt ? (now - Date.parse(cameAt)) / DAY : 0;
  if (here.getHours() < HOUR || here.getHours() >= UNTIL || (cadence === 'weekly' && here.getDay() !== 1)) return false;
  return !botAt || dayOf(now) - dayOf(Date.parse(botAt)) >= (away < 3 ? 1 : away < 7 ? 2 : 7);
}

const esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const link = (url, text) => (url ? `<a href="${esc(url).replace(/"/g, '&quot;')}">${esc(text)}</a>` : esc(text));
const TODO = ['reply', 'unsure', 'which', 'forms', 'questions', 'needs', 'unread', 'tailored'];   // the person waiting comes first (owner, 15 Dec 2026)
const SHOWN = 3;   // item lines a part shows in the chat; "+ N more" opens the rest
/** The parts as one Telegram message: {text (HTML), reply_markup}, in the one look of every Telegram message (src/tgcard.py; owner, 19 Dec 2026, via coordinator 27: "Yes, build it"):
 * one emoji and a bold title, the counts on one plain line; "To do today" first, one line an item (company in bold, its name opening it, then what happened); a part of names only is its count;
 * every other part a bold heading with its count, at most SHOWN lines (company · title · score) and "+ N more" as a link to the rest; ONE button, the first thing to do. Pure. */
export function botMessage(parts, locale = 'en') {
  const say = (key, count, more = {}) => dailyText(locale, key, {...(count === undefined ? {} : {count}), ...more});
  const ordered = [...parts].sort((a, b) => rank(a) - rank(b));
  const clip = (text, most) => (String(text).length > most ? `${String(text).slice(0, most - 1).trimEnd()}…` : String(text));
  const button = part => {   // the part's one button; one person waiting: "Reply to <them>", opening that reply
    if (part.id === 'reply') {
      const first = part.lines[0] || {}, who = first.press?.who || String(first.text ?? '').split(' · ')[0];
      if (part.n === 1) return first.see ? {text: clip(say('replyTo', undefined, {who}), 40), url: first.see.url} : part.button;
      return {text: say('repliesButton', part.n), url: (part.more || part.button)?.url};
    }
    return part.button;
  };
  // "Harbour · Platform Engineer": the company in bold (opening the item when it has a page), the role after it, cut at a separator.
  const named = (words, url) => {
    const [who, ...role] = String(words).split(' · '), name = companyName(who) || who;
    return [`<b>${url ? link(url, name) : esc(name)}</b>`, role.length && esc(shortTitle(role.join(' · ')))].filter(Boolean).join(' · ');
  };
  const match = line => {   // a match: company, title (its link), score
    const company = companyName(line.sub || '');
    return [company && `<b>${esc(company)}</b>`, link(line.url, shortTitle(line.text)), Number.isInteger(line.fit) && String(line.fit)].filter(Boolean).join(' · ');
  };
  const item = line => (typeof line !== 'object' ? esc(line)
    : Number.isInteger(line.fit) ? match(line) : [named(line.text ?? '', line.see?.url || line.url), line.chip && esc(clip(line.chip, 40))].filter(Boolean).join(' · '));
  const moreOf = part => {   // "+ 9 more", opening the rest
    const left = (part.n || part.lines.length) - Math.min(SHOWN, part.lines.length), to = (part.more || button(part))?.url;
    return left > 0 && part.lines.length ? (to ? link(to, say('plusMore', left)) : esc(say('plusMore', left))) : '';
  };
  const objects = part => part.lines.some(line => typeof line === 'object');
  // A part said only as its count still opens its own page: the message keeps one button, so the count is the way there (review, 19 Dec 2026).
  const opens = (part, words) => link(button(part)?.url, words);
  const todo = ordered.filter(part => TODO.includes(part.id)).flatMap(part => {
    if (part.id === 'which') return [`• ${opens(part, say('whichLine', part.n))}`];
    if (!objects(part)) {   // a part of names: its count, then the jobs; a form's question labels stay in the app (cut mid-sentence they read as noise)
      const names = part.id === 'questions' ? '' : part.lines.map(line => esc(line.text ?? line)).join(', ');
      return [`• ${opens(part, part.short || part.title)}${names ? `: ${names}` : ''}`];
    }
    return part.lines.slice(0, SHOWN).map(line => `• ${item(line)}`).concat(moreOf(part) ? [moreOf(part)] : []);
  });
  const rest = ordered.filter(part => !TODO.includes(part.id)).map(part => {
    if (part.quiet) return esc(part.title);
    if (!objects(part)) return [`<b>${opens(part, part.title)}</b>`, ...part.lines.slice(0, SHOWN).map(line => esc(line.text ?? line))].join('\n');   // under its own heading: the lines only ("Few new jobs")
    return [`<b>${esc(part.title)}${part.n ? ` (${part.n})` : ''}</b>`, ...part.lines.slice(0, SHOWN).map(line => `• ${item(line)}`), moreOf(part)].filter(Boolean).join('\n');
  });
  const counts = ordered.filter(part => part.short).slice(0, 3).map(part => part.short).join(' · ');
  const head = [`📋 <b>${esc(say('dayTitle'))}</b>`, counts && esc(counts)].filter(Boolean).join('\n');
  const first = ordered.map(button).find(it => it?.url);
  return {text: [head, todo.length && `<b>${esc(say('todo'))}</b>\n${todo.join('\n')}`, ...rest].filter(Boolean).join('\n\n'),
    reply_markup: {inline_keyboard: first ? [[{text: first.text, url: first.url}]] : []}};
}
const rank = part => { const at = TODO.indexOf(part.id); return at < 0 ? TODO.length + (part.quiet ? 2 : part.id === 'updates' ? 1 : 0) : at; };

/**
 * `gather({since, sent, few})` -> the parts for a channel whose last message went at `since` (ms, 0 = none); `channels()` the person's chosen ones; `send(method, body)` the site ({ok, sentAt}); `bot(text, extra)` the person's own bot (true = taken);
 * `allowed(row)` the person's switches. -> {tick(), leave()}. `tick` runs every few minutes and reads the store only when a list is due. `leave` takes the list back at once when e-mail is off.
 */
export function createDailyMessage(storage, {gather, channels, site, bot, allowed = () => true, now = Date.now, log = appLog}) {
  let busy = null;
  const list = async since => {
    const {sent, few} = bookOf(storage), recent = each => each.at > since;
    return (await gather({since, sent: sent.filter(recent).map(each => each.id), few: few && recent(few) ? few : null})).filter(part => !part.row || allowed(part.row));
  };

  async function email() {
    const book = bookOf(storage), at = now(), last = book.handed?.at || 0, quarterTo = new Date(at).setHours(HOUR - 1, 45, 0, 0);
    if (at >= last && at - last < EVERY_MS && !(at >= quarterTo && last < quarterTo)) return;
    const parts = await list(Date.parse(book.emailAt) || 0), tz = Intl.DateTimeFormat().resolvedOptions().timeZone, cameAt = bookOf(storage).cameAt || new Date(at).toISOString();
    const sign = createHash('sha1').update(JSON.stringify([parts, tz, cameAt])).digest('hex');
    if (book.joins.email && sign === book.handed?.sign) { write(storage, {handed: {at, sign}}); return; }
    const answer = await site('PUT', {tz, cameAt, parts});
    if (!answer?.ok) { log('daily', 'the list was not handed over', {error: String(answer?.error || '').slice(0, 80), joined: !!book.joins.email}); return; }   // it stays joined: the site still has the last list
    write(storage, {joins: {...bookOf(storage).joins, email: true}, emailAt: answer.sentAt || book.emailAt, handed: {at, sign}});
    log('daily', 'list handed over', {parts: parts.map(part => `${part.id}:${part.n}`).join(',')});
  }

  async function telegram() {
    const book = bookOf(storage), at = now();
    if (!botDue({now: at, cameAt: book.cameAt, botAt: book.botAt, cadence: storage.settings().notifyCadence})) return;
    const all = await list(Date.parse(book.botAt) || 0), isNew = part => part.keys.some(key => !book.botKeys.includes(key));
    const parts = all.filter(part => !part.once || isNew(part));
    // Why (owner, 22 Dec 2026: "This information should reach the user at least once per day"): what still waits (a part not marked `once`) is said again the next day, new or not.
    if (!parts.some(part => !part.once || isNew(part))) return;
    const {text, reply_markup} = botMessage(parts, notificationLanguage(storage));
    if (!await bot(text, {parse_mode: 'HTML', disable_web_page_preview: true, reply_markup})) { log('daily', 'Telegram did not take the message'); return; }
    // Why (Gitar on #4701): joined only once Telegram took a message, or the older ones would stop while nothing arrives.
    write(storage, {joins: {...bookOf(storage).joins, telegram: true}, botAt: new Date(at).toISOString(), botKeys: [...new Set(all.flatMap(part => part.keys))]});
    log('daily', 'sent by Telegram', {parts: parts.map(part => `${part.id}:${part.n}`).join(',')});
  }

  // E-mail is off: the site forgets the list. Kept as joined until it has, so it is asked again.
  async function leave() {
    if (channels().includes('email') || !joins(storage, 'email')) return;
    if ((await site('DELETE'))?.ok) write(storage, {joins: {...bookOf(storage).joins, email: false}, handed: null});
  }

  async function look() {
    const by = channels();
    if (!by.includes('telegram') && joins(storage, 'telegram')) write(storage, {joins: {...bookOf(storage).joins, telegram: false}});
    for (const step of [leave, by.includes('email') && email, by.includes('telegram') && telegram].filter(Boolean)) {
      await step().catch(error => log('daily', 'not done', {step: step.name, error: String(error?.message || error).slice(0, 160)}));
    }
  }
  return {leave, tick: () => (busy ||= look().finally(() => { busy = null; }))};
}
