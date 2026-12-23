// The person's switch for each e-mail the app and its runs send (Settings → Notifications and Settings → Automation/Apply; spec jobadabra-web docs/superpowers/specs/2026-11-05-service-mail-rules-design.md §2, §4).
// One stored value per person and row, kept by the website (GET/POST /api/mail/choices); this file reads and writes it, never keeps a second copy except a mirror the engine's env needs synchronously.
// Owner, 5-6 Nov 2026: "each users sets his own emails" and "Only the person": the choice is final, and no Admin stop overrides it. The Mac never sends mail itself: it posts to our API (notify-channel.js).
// Invariants: a row the person never chose shows (and acts) as the suggested default of their mode; a row they chose is never reset by a mode change; a failed save leaves the switch where it was and says so.
// Guard: test/unit/main/mail-choices.test.js.
import {notificationFailure} from '../i18n/notification-notices.js';
import {transferDisplay} from '../i18n/display-values.js';
import {osText} from '../i18n/platform.js';
import {call, channelsOf, installKey} from './notify-channel.js';
import {joins} from './daily-message.js';
import {rowLine} from '../renderer/email-consent-words.js';
import * as hosted from './hosted-search.js';
import * as phoneTelegram from './phone-telegram.js';

/** Why (6 Nov 2026, coordinator): the switches were held back until the site stored the row on a mail it holds for the digest and answered the rows for a person with no address (jobadabra-web #463, migration 0139,
 *  deployed). They are shown now; this stays the one line that hides the screens and keeps the engine's off-list and the automatic writes inert. */
export const MAIL_SWITCHES_SHOWN = true;

export const ROWS = ['app-matches', 'app-needs-you', 'app-applied', 'app-reminder', 'app-ready', 'app-weekly', 'app-stopped', 'app-nothing'];
/** The four automation mails (owner, 8 Nov 2026, "On everywhere"): they start on in both modes once e-mail is on; the website's registry suggests `mail` for them in each. */
export const AUTOMATION = ['app-needs-you', 'app-applied', 'app-reminder', 'app-ready'];
/** The two mails from Jobadabra itself ("News from Jobadabra" card): the site keeps each as its own list, never as part of an app row, and sends its `name`/`when` words. Owner, 6 Nov 2026: "I like the 2 switches". */
export const NEWS = ['releases', 'tips'];
const WHERE = {
  mac: osText('From your Mac: only while your Mac is awake and the app is open. If it isn\'t, no e-mail is sent.', process.platform),
  always: osText('From Always on: on schedule, even with your Mac off.', process.platform),
  daily: osText('In the daily e-mail, even with your Mac off.', process.platform),
};
// Why (23 Dec 2026, coordinator 27): since the one daily message (13 Dec) our site mails these at 10:00 with this computer off too, and the switches still said "If it isn't, no e-mail is sent".
const IN_DAILY = ['app-matches', 'app-needs-you', 'app-applied', 'app-ready'], FROM_MAC = ['app-needs-you', 'app-applied', 'app-reminder'];
/** Where a row's mail comes from: 'daily' once e-mail has joined the daily message (lib/daily-message.js joins), 'mac' for what this computer sends itself in every mode, else the mode. `id` '' = the line over all the rows. Pure. */
export function fromOf(id, mode, joined) {
  if (joined && (mode === 'mac' ? !id || IN_DAILY.includes(id) : id === 'app-needs-you' || id === 'app-applied')) return 'daily';
  return FROM_MAC.includes(id) ? 'mac' : mode;
}
/** The lines over the rows: `where` over all of them, `applyWhere` over Apply's two. */
export const leadsOf = (mode, joined) => { const from = fromOf('', mode, joined), applyFrom = fromOf('app-applied', mode, joined); return {from, where: WHERE[from], applyFrom, applyWhere: WHERE[applyFrom]}; };
const WORDS = {not_saved: 'Could not save it just now. The switch is back where it was; try again in a minute.', app_only: 'Only this app can change it.', no_address: 'Add your e-mail address first.', unauthorized: 'This install could not be recognised by the website. Try again in a minute.'};
const WORD_KEYS = {not_saved: 'notSaved', app_only: 'appOnly', no_address: 'noAddress', unauthorized: 'unauthorized'};
// Follow the existing reason/error priority; only known authored fields acquire private display metadata.
const reasonFailure = (result, reason, source) => Object.hasOwn(WORD_KEYS, reason) ? notificationFailure(result, WORD_KEYS[reason]) : result.error === source.error ? transferDisplay(source, result) : result;
const passedFailure = (source, result) => source.error ? transferDisplay(source, result) : notificationFailure(result, 'notSaved');

/** The refusal of a switch pressed with no address anywhere: the words, and `need` for the row's way to the field (pages/mail-switches.js). */
export const needsAddress = () => notificationFailure({ok: false, error: WORDS.no_address, need: 'address'}, 'noAddress');

/** 'always' when Always on runs (our servers or the person's own GitHub), else 'mac'. The mode only picks which defaults show; it never changes a choice. */
export function modeOf(storage) {
  return storage.settings().cloud?.repo || hosted.state(storage).on ? 'always' : 'mac';
}

/** True when e-mail is on for this person (an address and their yes): only then does a row's mail go anywhere. */
export const emailing = storage => channelsOf(storage).includes('email');

/** The switch's state for a mode: shown (not 'hidden' there), on (the choice, else the suggested default: anything but 'no'), and the line saying where it comes from.
 *  Before e-mail is on (`emailing` false) every row shows off: the suggestion is a tag the person acts on ("Suggested"), never mail that starts by itself (owner, 6 Nov 2026). */
export function viewOf(row, mode, emailingNow = true, joined = false) {
  const suggested = row.suggested?.[mode] || 'no';
  const likely = suggested !== 'no' && suggested !== 'hidden', from = fromOf(row.id, mode, joined);
  return {id: row.id, name: row.name, when: row.when, choice: row.choice || '', shown: suggested !== 'hidden', on: emailingNow && (row.choice ? row.choice === 'on' : suggested !== 'no'), suggested: !emailingNow && likely, from, where: WHERE[from],
    ...(emailingNow && row.phone === true ? {phone: true, ...(row.confirm === true ? {confirm: true} : {})} : {})};   // phone: the site mails this person a form kept open on our server; confirm: once the address is confirmed (jobadabra-web api/mail-choices.js)
}

// Why (#3344, review): a row the site no longer holds 'off' is not an off the app wrote; its entry leaves the list on every read (a row absent from the answer keeps its entry). It narrows the window, it cannot close it: a person's later off looks like the app's.
const mirror = (storage, rows) => {
  const appOff = storage.settings().mailRowsAppOff || [], still = appOff.filter(id => { const row = rows.find(entry => entry.id === id); return !row || row.choice === 'off'; });
  storage.saveSettings({mailRows: rows.map(({id, choice, suggested}) => ({id, choice: choice || '', suggested})), ...(still.length === appOff.length ? {} : {mailRowsAppOff: still})});
};

/** Reads the rows from the website: -> {ok, mode, where, rows: [view], news: [{id, name, when, on}]} or {ok: false, error}. Keeps the mirror the engine's env reads. Never throws.
 *  The website answers the rows for a person with no address too (web #463); a `no_address` refusal from an older answer still shows no rows. */
export async function read(storage, fetcher = globalThis.fetch) {
  const answer = await call(storage, 'GET', '/api/mail/choices', null, fetcher);
  const none = !answer.ok && answer.reason === 'no_address';
  if (!answer.ok && !none) return reasonFailure({ok: false, error: WORDS[answer.reason] || answer.error || 'The website could not be reached.', reason: answer.reason || ''}, answer.reason, answer);
  const rows = none || !Array.isArray(answer.rows) ? [] : answer.rows, mode = modeOf(storage), going = emailing(storage), joined = going && joins(storage, 'email');
  const news = none || !Array.isArray(answer.news) ? [] : answer.news.filter(item => NEWS.includes(item?.id) && typeof item.name === 'string').map(({id, name, when, on}) => ({id, name, when: String(when || ''), on: on === true}));   // the site's own answer: off when it holds none
  mirror(storage, rows);   // no address = no rows: the engine's off-list must not keep honouring an earlier address's choices
  return {ok: true, mode, ...leadsOf(mode, joined), emailing: going, note: storage.settings().mailNote || '', news, rows: rows.map(row => ({...viewOf(row, mode, going, joined), ...phoneTelegram.viewOf(storage, row)})).filter(row => row.shown)};
}

/** One press: stores the person's choice for a row or a news mail, with the app's own key (the website refuses a repo's key). -> {ok} or {ok: false, error: words}. The mirror (app rows only: the engine never sends news) follows only a saved choice. */
export async function set(storage, row, on, fetcher = globalThis.fetch) {
  if (!ROWS.includes(row) && !NEWS.includes(row) || typeof on !== 'boolean') return {ok: false, error: 'That e-mail is not one of the switches.'};
  if (!/^JPF1\./.test(installKey(storage))) return notificationFailure({ok: false, error: 'No install key yet: open the app online once, then try again.'}, 'keyMissing');
  const answer = await call(storage, 'POST', '/api/mail/choices', {mail: row, on}, fetcher);
  if (!answer.ok) return reasonFailure({ok: false, error: WORDS[answer.reason] || answer.error, ...(answer.reason === 'no_address' ? {need: 'address'} : {})}, answer.reason, answer);   // need: what the person fills in on the Notifications card; the switch row draws the way there
  if (NEWS.includes(row)) return {ok: true};
  mirror(storage, (storage.settings().mailRows || []).map(entry => (entry.id === row ? {...entry, choice: on ? 'on' : 'off'} : entry)));
  if (storage.settings().mailNote) storage.saveSettings({mailNote: ''});   // a saved press leaves the screen true to the site: an older refusal's words go
  return {ok: true};
}

/** The rows that are off for the person now (their choice, else the suggested default of the current mode): what the engine's env and the app's own senders honour. Empty while the switches are hidden
 *  or the rows were never read (then today's behaviour holds, and the website still holds a row the person turned off). */
export function mailOff(storage, shown = MAIL_SWITCHES_SHOWN) {
  if (!shown) return [];
  const mode = modeOf(storage);
  return (storage.settings().mailRows || []).filter(row => ROWS.includes(row.id) && !viewOf(row, mode, true).on).map(row => row.id);
}

/** The engine's env for the rows that are off: {JOBADABRA_MAIL_OFF: 'a,b'}, or {} when none (always {} while the switches are hidden). */
export const mailOffEnv = (storage, shown = MAIL_SWITCHES_SHOWN) => { const off = mailOff(storage, shown); return off.length ? {JOBADABRA_MAIL_OFF: off.join(',')} : {}; };

/** True when the app may send this row's mail: the person has it on (or never chose and the default is on). */
export const allowed = (storage, row, shown = MAIL_SWITCHES_SHOWN) => !mailOff(storage, shown).includes(row);

const likelyOn = (row, mode) => ['digest', 'mail'].includes(row.suggested?.[mode]);

/**
 * Writes, once, every row this mode shows that the person never chose: `wantOn(row, mode)` says on, the rest are stored OFF. Why (6 Nov 2026, coordinator): the website holds only an explicit "off", so a row nobody
 * wrote would still be sent once the engine names it, whatever the screen showed. Rows the person chose are left alone, and rows hidden in this mode are not written (an Always-on-only row must still follow
 * its default when Always on is turned on later). `except`: a row the caller stores itself. -> {ok, written: [ids]} or {ok: false, error, written}.
 */
async function writeUnchosen(storage, wantOn, fetcher, except = '') {
  const answer = await call(storage, 'GET', '/api/mail/choices', null, fetcher);
  if (!answer.ok) return reasonFailure({ok: false, error: answer.error || WORDS[answer.reason] || 'The website could not be reached.', written: []}, answer.error ? '' : answer.reason, answer);
  const mode = modeOf(storage), rows = Array.isArray(answer.rows) ? answer.rows : [];
  mirror(storage, rows);
  const todo = rows.filter(row => !row.choice && row.id !== except && ROWS.includes(row.id) && row.suggested?.[mode] !== 'hidden');
  const pairs = todo.map(row => [row.id, wantOn(row, mode)]), done = await writeRows(storage, pairs, fetcher);
  const wroteOff = pairs.filter(([id, on]) => !on && done.written.includes(id)).map(([id]) => id);   // Why (#3344): the site cannot tell these 'off' from the person's; this install remembers it wrote them
  if (wroteOff.length) storage.saveSettings({mailRowsAppOff: [...new Set([...(storage.settings().mailRowsAppOff || []), ...wroteOff])]});
  if (done.ok) storage.saveSettings({mailRowsSettled: new Date().toISOString()});
  return done;
}

// Why (6 Nov 2026, review): one POST per row in turn could hold a press for ~50 s on a slow site (8 s cap each); the writes are independent, so they go together. [[row, on]] -> {ok, written: [ids]} or the first refusal with what did land.
async function writeRows(storage, pairs, fetcher) {
  const results = await Promise.all(pairs.map(async ([id, on]) => ({id, done: await set(storage, id, on, fetcher)})));
  const written = results.filter(result => result.done.ok).map(result => result.id), failed = results.find(result => !result.done.ok);
  return failed ? transferDisplay(failed.done, {...failed.done, written}) : {ok: true, written};
}

/**
 * The person pressed a switch: off stores it, on is also the first turn-on of e-mail when it is not on yet (turnOn). A saved press is remembered in `settings.mailRowsPressed` (the rows the person turned OFF themselves):
 * it is how a later automatic write tells their off from one the app wrote (Always on turning everything on keeps these off). -> {ok, addressSaved?} or {ok: false, error: words}.
 */
export const choose = (storage, row, on, options = {}) => queued(async () => {
  const done = on ? await turnOnNow(storage, row, options) : await set(storage, row, on, options.fetcher);
  if (!done.ok || NEWS.includes(row)) return done;   // a news mail is not an app row: nothing of it is kept beside the person's own rows
  const kept = new Set(storage.settings().mailRowsPressed || []);
  if (on) kept.delete(row); else kept.add(row);
  storage.saveSettings({mailRowsPressed: [...kept], mailRowsAppOff: (storage.settings().mailRowsAppOff || []).filter(id => id !== row)});   // a press makes the row the person's, whoever wrote it off before
  return done;
});

/**
 * Always on was just turned on (owner, 6 Nov 2026: "all the automation notifications should turn to on, by default"): every row Always on shows turns on in one go through the same write as a press, except a row the person
 * turned off themselves (`mailRowsPressed`: "Only the person"). Design (#3344, 6 Nov 2026): a row has one of four states, kept by one owner each: never chosen (the site holds '' ), on, off by the person (the site holds 'off'; this install's `mailRowsPressed` if
 * they pressed it here) and off by the app (the site holds the same 'off'; this install's `mailRowsAppOff` lists the rows IT wrote off: writeUnchosen). Always on writes a row on only when the site holds no choice or this install wrote the 'off' itself; an 'off' this
 * install did not write is the person's (turned off on another install) and is never overwritten. A press (choose) makes a row the person's. Limits: the list is only this install's memory, so an app-written 'off' from another install or from before
 * #3344 stays off (the safe direction; one press turns it on), and a person's later off of a row this install wrote off cannot be told from the app's until the next read shows the site no longer holds it; the root, who wrote an 'off', is the site's to keep. Nothing while the switches are hidden, for a person with no address, or
 * with no install key. A refusal keeps its words in `settings.mailNote` (the Notifications card shows them) and the screen follows what the site holds. -> {ok, written: [ids]} or {ok: false, error, written}. Never throws.
 */
export const alwaysOnTurnedOn = (storage, fetcher = globalThis.fetch, shown = MAIL_SWITCHES_SHOWN) => queued(() => alwaysOnNow(storage, fetcher, shown));

async function alwaysOnNow(storage, fetcher, shown) {
  try {
    if (!shown || !/^JPF1\./.test(installKey(storage))) return {ok: true, written: []};
    const answer = await call(storage, 'GET', '/api/mail/choices', null, fetcher);
    if (!answer.ok) return answer.reason === 'no_address' ? {ok: true, written: []} : reasonFailure({ok: false, error: answer.error || WORDS[answer.reason] || 'The website could not be reached.', written: []}, answer.error ? '' : answer.reason, answer);
    const rows = Array.isArray(answer.rows) ? answer.rows : [], pressed = storage.settings().mailRowsPressed || [], appOff = storage.settings().mailRowsAppOff || [];
    mirror(storage, rows);
    // Why (#3344, 6 Nov 2026): the site holds one 'off' for the person's press and for the app's own write; only this install knows which it wrote, so any other 'off' is the person's, turned off on another install.
    const todo = rows.filter(row => ROWS.includes(row.id) && row.suggested?.always !== 'hidden' && row.choice !== 'on' && !pressed.includes(row.id) && (!row.choice || appOff.includes(row.id)));
    const done = await writeRows(storage, todo.map(row => [row.id, true]), fetcher);
    storage.saveSettings({mailRowsAppOff: (storage.settings().mailRowsAppOff || []).filter(id => !done.written.includes(id))});   // written on: no longer an off the app holds; read again, another path may have added rows while the writes ran
    storage.saveSettings({mailNote: done.ok ? '' : `Not every e-mail could be turned on just now: ${done.error || WORDS.not_saved}`});
    return done;
  } catch { return notificationFailure({ok: false, error: WORDS.not_saved, written: []}, 'notSaved'); }
}

/**
 * A row turned ON. When e-mail is not on yet this press is the act: the address (the typed one, else the one kept for e-mail, else the CV's: `address`) goes to our site, the Email channel turns on
 * (`save` = the handler's saver, which also moves Always on) and the consent stores this row's own line; every other row the person never chose is stored off (on in Always on), then this row on. -> {ok, addressSaved?} or
 * {ok: false, error: words}: a refusal anywhere puts the switch back. Owner, 6 Nov 2026: "When they turn a mail on" is when the address reaches our server.
 */
export const turnOn = (storage, row, options = {}) => queued(() => turnOnNow(storage, row, options));

// Why (6 Nov 2026, Gitar on #3335): two first presses on different rows both saw "e-mail not on", both wrote the unchosen rows, and each stored the other's row off after it had been turned on; and Always on's write, running in the background, could land its "on" after a press's "off". Every writer (a press, the first turn-on, Always on turning everything on) runs one at a time, in order: a later one reads what the earlier one left.
let turning = Promise.resolve();
function queued(job) {
  const run = turning.then(job);
  turning = run.catch(() => {});
  return run;
}

/**
 * A news mail turned ON: the mail is ours, not one of the app's rows, so the press sends the address to our site (the site needs one to keep the answer) and nothing else: it never adds `email` to the person's channels, never
 * records the app-mail consent and never writes an app row, so no digest or nudge starts because someone asked for "What's new". Why (6 Nov 2026, Gitar on #3343): through the app rows' first turn-on it did all three.
 * With e-mail already on the site has the address. -> {ok, addressSaved?} or {ok: false, error: words}.
 */
async function newsOn(storage, row, address, fetcher) {
  let addressSaved = false;
  if (!emailing(storage)) {
    if (!address) return needsAddress();
    const sent = await call(storage, 'PUT', '/api/account/email', {email: address}, fetcher);
    if (!sent.ok) return reasonFailure({ok: false, error: sent.error || WORDS[sent.reason] || WORDS.not_saved, ...(sent.code === 'taken' ? {need: 'address'} : {})}, sent.error ? '' : sent.reason, sent);
    addressSaved = true;
  }
  const done = await set(storage, row, true, fetcher);
  return done.ok ? {ok: true, addressSaved} : done;
}

async function turnOnNow(storage, row, {address = '', name = '', save, fetcher = globalThis.fetch} = {}) {
  if (NEWS.includes(row)) return newsOn(storage, row, address, fetcher);
  let addressSaved = false;
  if (!emailing(storage)) {
    if (!address) return needsAddress();
    const saved = await save({by: [...new Set([...channelsOf(storage), 'email'])], email: address, consentVia: 'settings', consentGiven: 'switched', consentWording: rowLine(name || row)});
    if (!saved.ok) return passedFailure(saved, {ok: false, error: saved.error || WORDS.not_saved, ...(saved.join ? {join: saved.join} : {})});   // join: a code was e-mailed (lib/email-join.js)
    addressSaved = true;
    // Why (6 Nov 2026, owner; 8 Nov 2026, owner: "On everywhere"): without Always on the other rows start off; with it everything starts on, and the four automation mails (AUTOMATION) start on in both.
    const others = await writeUnchosen(storage, (other, mode) => mode === 'always' || AUTOMATION.includes(other.id), fetcher, row);   // Why (8 Nov 2026, owner: "On everywhere"): the four automation mails start on in Mac only too
    if (!others.ok) {   // Why (6 Nov 2026, review): a press that fails must leave nothing half-done: e-mail goes back off (and its consent is withdrawn), so a retry starts the whole block again
      await save({by: channelsOf(storage).filter(name => name !== 'email')}).catch(() => {});
      return passedFailure(others, {ok: false, error: others.error || WORDS.not_saved});
    }
  }
  const done = await set(storage, row, true, fetcher);
  return done.ok ? {ok: true, addressSaved} : done;
}

/** The CV step's switch left on: the mode's suggested rows turn on and every other row is stored off (writeUnchosen). While the switches are hidden nothing is written: the person cannot see the rows, and a row
 *  stored off would stop its mail on the site. -> {ok, turned: [ids]} or {ok: false, error}. */
export async function turnOnSuggested(storage, fetcher = globalThis.fetch, shown = MAIL_SWITCHES_SHOWN) {
  if (!shown) return {ok: true, turned: []};
  const done = await writeUnchosen(storage, likelyOn, fetcher);
  if (!done.ok) return transferDisplay(done, {ok: false, error: done.error, turned: []});
  const mode = modeOf(storage), rows = storage.settings().mailRows || [];
  return {ok: true, turned: done.written.filter(id => likelyOn(rows.find(row => row.id === id) || {}, mode))};
}

/** Once, for someone who already has e-mail on when the switches arrive: the same writes as the CV step (suggested on, the rest off), so what they see is what is sent. Needs the switches shown (the gate),
 *  an install key and e-mail on; a failure leaves the flag unset and the next start tries again. -> true when it wrote. Never throws. */
export async function settle(storage, fetcher = globalThis.fetch, shown = MAIL_SWITCHES_SHOWN) {
  try {
    if (!shown || !emailing(storage) || storage.settings().mailRowsSettled || !/^JPF1\./.test(installKey(storage))) return false;
    return (await writeUnchosen(storage, likelyOn, fetcher)).ok;
  } catch { return false; }
}

/**
 * Once, for someone who turned e-mail on before 8 Nov 2026: the four automation mails now start on in Mac only too (owner, "On everywhere"), but this install wrote `app-needs-you` and `app-applied` OFF under the old
 * default (writeUnchosen). Those app-written offs, and only those (never one the person pressed here: `mailRowsPressed`; never an 'off' this install did not write: it may be theirs from another install), are written on.
 * Needs the switches shown, an install key and e-mail on; a failure leaves the flag unset and the next start tries again. -> true when it ran to the end. Never throws.
 */
export const automationOn = (storage, fetcher = globalThis.fetch, shown = MAIL_SWITCHES_SHOWN) => queued(async () => {
  try {
    if (!shown || !emailing(storage) || storage.settings().mailAutomationOnAt || !/^JPF1\./.test(installKey(storage))) return false;
    const appOff = storage.settings().mailRowsAppOff || [], pressed = storage.settings().mailRowsPressed || [];
    const mine = appOff.filter(id => AUTOMATION.includes(id) && !pressed.includes(id));
    if (mine.length) {
      const answer = await call(storage, 'GET', '/api/mail/choices', null, fetcher);
      if (!answer.ok) return false;
      const rows = Array.isArray(answer.rows) ? answer.rows : [];
      const todo = mine.filter(id => rows.find(row => row.id === id)?.choice === 'off');   // a row the site no longer holds off is already not an off the app holds
      const done = await writeRows(storage, todo.map(id => [id, true]), fetcher);
      storage.saveSettings({mailRowsAppOff: (storage.settings().mailRowsAppOff || []).filter(id => !done.written.includes(id) && (todo.includes(id) || !mine.includes(id)))});
      if (!done.ok) return false;
    }
    storage.saveSettings({mailAutomationOnAt: new Date().toISOString()});
    return true;
  } catch { return false; }
});
