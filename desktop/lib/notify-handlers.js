// Settings → Notifications over IPC: read and save "Tell me by" and the e-mail address (lib/notify-channel.js). Demo mode never reaches our site.
// Guarded by test/unit/main/notify-channel.test.js and test/guards/rules/ipc.test.js.
import {notificationReply, mailChoicesReply} from '../i18n/notification-notices.js';
import {dailyChoiceSaved} from './daily-message.js';
import * as channel from './notify-channel.js';
import * as join from './email-join.js';
import {followNotify} from './hosted-email.js';
import {createNotifyMoments} from './notify-moments.js';
import {waitingMessageFor} from './waiting-message.js';
import * as consent from './email-consent.js';
import * as mail from './mail-choices.js';
import * as phoneTelegram from './phone-telegram.js';
import {cvAddress, view as consentView} from './email-from-cv.js';
import {LINE, FAILED} from '../renderer/email-consent-words.js';
import {readDetailsWith} from './install-names.js';
import * as contact from './contact.js';

// Demo mode's rows: the real views over the built-in rows, never the website. JOBADABRA_DEMO_MAIL picks what a preview shows, words joined by commas: `off` = switches hidden, `suggested` = e-mail not on yet (all off, with the Suggested tag), `mac` = no Always on, `old` = not in the daily message yet, `phone` = a form can be opened on the phone, `confirm` = once the address is confirmed.
// Fictional rows for demo mode only (the real ones come from the website, never a copy in the app).
const DEMO_ROWS = [
  {id: 'app-matches', name: 'New matches', when: 'a search finds new jobs', suggested: {mac: 'digest', always: 'digest'}}, {id: 'app-needs-you', name: 'An application needs you', when: 'an application waits', suggested: {mac: 'mail', always: 'mail'}},
  {id: 'app-applied', name: 'Applied for you', when: 'Full automation sent an application', suggested: {mac: 'mail', always: 'mail'}},
  {id: 'app-reminder', name: 'Interview reminder', when: 'the evening before an interview', suggested: {mac: 'mail', always: 'mail'}}, {id: 'app-ready', name: 'Forms ready to check', when: 'a night ends with forms ready', suggested: {mac: 'mail', always: 'mail'}}, {id: 'app-weekly', name: 'Weekly summary', when: 'Mondays', suggested: {mac: 'mail', always: 'mail'}},
  {id: 'app-stopped', name: 'Always on stopped working', when: 'a run fails', suggested: {mac: 'hidden', always: 'mail'}}, {id: 'app-nothing', name: 'Nothing found for days', when: 'days with no new match', suggested: {mac: 'hidden', always: 'mail'}},
].map(row => ({...row, choice: ''}));
// The two news mails, fictional like the rows; both start off (owner, 6 Nov 2026: nobody is signed up before saying yes).
const DEMO_NEWS = [{id: 'releases', name: "What's new", when: 'a new version and what changed', on: false}, {id: 'tips', name: 'News and tips', when: 'offers, tips, and a reminder if you have been away', on: false}];
const demoRows = (storage, state = process.env.JOBADABRA_DEMO_MAIL || '') => {
  const has = word => state.split(',').includes(word);
  if (has('off')) return {ok: true, hidden: true, rows: []};
  const mode = has('suggested') || has('mac') ? 'mac' : mail.modeOf(storage), going = !has('suggested'), joined = going && !has('old');   // the demo profile has Always on: its rows follow it, so the status beside Find jobs and the switch agree
  const asked = row => (row.id === 'app-needs-you' && (has('phone') || has('confirm')) ? {...row, phone: true, confirm: has('confirm')} : row);
  const chat = row => (row.id === 'app-needs-you' && (has('telegram') || has('telegram-on')) ? {...row, phone: true, telegram: {on: has('telegram-on')}} : row);
  return {ok: true, mode, ...mail.leadsOf(mode, joined), emailing: going, news: DEMO_NEWS.map(item => ({...item})), rows: DEMO_ROWS.map(row => chat(mail.viewOf(asked(row), mode, going, joined))).filter(row => row.shown)};
};

const MOMENTS = ['confirm', 'stopped', 'waited', 'lost', 'match', 'reply', 'recruiter'];

// Preview only: the other profiles on the address (JOBADABRA_DEMO_OTHERS = how many; 3 = the address is full).
function demoOthers() {
  const installs = [['Alex Example · SRE · Geneva', 'Alex\'s MacBook', 2], ['Alex Example · Cloud Engineer · Bern', 'OFFICE-PC', 9], ['', '', 40]].slice(0, Number(process.env.JOBADABRA_DEMO_OTHERS) || 1);
  return {full: installs.length === 3, installs: installs.map(([profile, computer, days], at) => ({id: String(at), profile, computer, lastSeen: new Date(Date.now() - days * 86400000).toISOString()}))};
}

export function registerNotifyHandlers({ipcMain, storage, DEMO, log}) {
  readDetailsWith(contact.read);   // the profile's name for its e-mails
  const moments = createNotifyMoments(storage);
  if (!DEMO) setTimeout(() => mail.settle(storage).then(() => mail.automationOn(storage)).catch(() => {}), 20000).unref?.();   // once, for someone who already has e-mail on: settle (unchosen rows written), then automationOn (the app-written offs of the four automation mails go on; lib/mail-choices.js); after start-up has made the install key
  ipcMain.handle('notifyState', async () => {
    if (DEMO && process.env.JOBADABRA_DEMO_MAIL === 'suggested') return {by: ['app'], chosen: ['app'], telegram: channel.telegramReady(storage), email: '', confirmed: false, cadence: 'daily', reached: true};   // a preview of the first run: e-mail is not on yet, no address on our site
    if (DEMO && process.env.JOBADABRA_DEMO_MAIL === 'pending') return {by: ['email', 'app'], chosen: ['email', 'app'], telegram: false, email: 'alex@example.com', confirmed: process.uptime() > Number(process.env.JOBADABRA_DEMO_CONFIRMS || Infinity), cadence: 'daily', reached: true, sending: true};   // a preview: the link is not pressed yet (JOBADABRA_DEMO_CONFIRMS: pressed after so many seconds)
    if (DEMO && process.env.JOBADABRA_DEMO_MAIL === 'join') return {by: ['app'], chosen: ['app'], telegram: channel.telegramReady(storage), email: '', confirmed: false, cadence: 'daily', reached: true, join: 'alex@example.com'};   // a preview: the code is awaited
    if (DEMO) return {by: ['email', 'app'], chosen: ['email', 'app'], telegram: channel.telegramReady(storage), email: 'alex@example.com', confirmed: true, cadence: 'daily', reached: true};
    return {...await channel.state(storage), join: join.waitingFor(storage)};
  });
  // The pop-ups (lib/notify-moments.js): `moment` is the next one the main process knows (an application that waited, an address reminder, Full automation with nobody to tell) or null; `seenAt`/`backAt`
  // (lib/window-seen.js) and `done` are what the window needs to judge the moments it detects itself (a match or Gmail update while the person was away, a recruiter waiting). Demo mode shows none.
  ipcMain.handle('notifyMoment', async () => {
    if (DEMO) return null;
    const read = await channel.state(storage).catch(() => null), state = read && {...read, join: join.waitingFor(storage)}, settings = storage.settings();
    return {allowed: moments.allowed(state), moment: moments.next(state, Date.now(), {waited: waitingMessageFor(storage).waitedFor()}), seenAt: settings.windowSeenAt || '', backAt: settings.windowBackAt || '', done: moments.done(), state};
  });
  ipcMain.handle('notifyMomentShown', async (_, moment) => { if (!DEMO && MOMENTS.includes(moment)) moments.shown(moment); });
  // The card's Resend: the confirm mail again (jobadabra-web #333). Demo mode never reaches our site.
  ipcMain.handle('notifyResend', async () => {
    if (DEMO) return {ok: true};
    const result = await channel.resend(storage);
    log('notify', result.ok ? 'confirm mail sent again' : 'confirm mail not sent again', {code: result.code || ''});
    return notificationReply(result);
  });
  // The person's switch per e-mail (lib/mail-choices.js): both screens (Notifications, Automation) read and write the one value the website keeps. `hidden` only if MAIL_SWITCHES_SHOWN is turned off.
  // Demo mode shows fictional rows and never reaches our site.
  ipcMain.handle('mailChoices', async () => {
    if (DEMO) return mailChoicesReply(demoRows(storage));
    if (!mail.MAIL_SWITCHES_SHOWN) return {ok: true, hidden: true, rows: []};
    return mailChoicesReply(await mail.read(storage));
  });
  // A press: off stores the choice; on, for a person whose e-mail is not on yet, is also the act that sends the address (the typed one, else the saved one, else the CV's) and turns the Email channel on (lib/mail-choices.js turnOn).
  ipcMain.handle('mailChoiceSet', async (_, row, on, {address = '', name = ''} = {}) => {
    if (DEMO) return process.env.JOBADABRA_DEMO_MAIL === 'suggested' && on && !address ? notificationReply(mail.needsAddress()) : {ok: true};   // a preview of the refusal: no address yet
    const result = typeof on !== 'boolean' ? {ok: false, error: 'That e-mail is not one of the switches.'}
      : await mail.choose(storage, row, on, {address: on ? String(address).trim().toLowerCase() || channel.emailOf(storage) || await cvAddress(storage) : '', name: String(name), save});
    log('notify', result.ok ? 'mail switch saved' : 'mail switch not saved', {row: String(row), on: !!on, addressSaved: !!result.addressSaved, error: result.error || ''});
    void phoneTelegram.settle(storage).catch(() => {});   // the row off: its link in Telegram ends too
    return notificationReply(result);
  });
  // The link to a kept-open form in Telegram too (lib/phone-telegram.js): on only after the window asked its question and the person said yes.
  ipcMain.handle('phoneTelegramSet', async (_, on) => {
    if (DEMO) return {ok: true};
    if (on !== true) return phoneTelegram.turnOff(storage);
    return phoneTelegram.turnOn(storage, async () => (await mail.read(storage)).rows?.some(row => row.telegram));
  });
  if (!DEMO) phoneTelegram.keepSettled(storage);
  // The e-mail consent line (lib/email-consent.js): the CV's address and where it is still asked; giving it saves the CV's address through the one way to the site (channel.save), which stores the consent.
  ipcMain.handle('emailConsentView', async () => DEMO ? {address: 'alex.example@example.com', consented: false, wording: LINE, askCv: true, askAlwaysOn: true} : consentView(storage));
  ipcMain.handle('emailConsentAsked', async (_, place) => { if (!DEMO) consent.asked(storage, place); });
  ipcMain.handle('emailConsentGive', async (_, {where, given} = {}) => {
    if (DEMO) return {ok: true};
    const address = await cvAddress(storage);
    if (!address || !consent.PLACES.includes(where)) return {ok: false, error: FAILED};
    const result = await save({by: [...new Set([...channel.channelsOf(storage), 'email'])], email: address, consentVia: where, consentGiven: consent.GIVEN.includes(given) ? given : 'switched'});
    if (result.ok && where === 'cv') {   // Continue with the switch on = "e-mail me app notifications": the suggested rows of the person's mode turn on, stored as their choices (a refusal here never fails the step)
      const rows = await mail.turnOnSuggested(storage).catch(error => ({ok: false, error: error.message}));
      log('notify', rows.ok ? 'CV step turned on the suggested mails' : 'CV step could not store the suggested mails', {rows: (rows.turned || []).join(','), error: rows.error || ''});
    }
    if (result.join) return notificationReply(result);   // a code was e-mailed: the words say so, and the pop-up opens the card with the code field
    return result.ok ? {ok: true} : {ok: false, error: FAILED, why: result.error || ''};
  });
  async function save(choice) {
    const result = await join.saveOrJoin(storage, choice);
    log('notify', result.ok ? 'saved' : 'not saved', {by: (choice.by || []).join(','), email: !!choice.email, error: result.error || '', consent: choice.consentVia || ''});
    if (result.ok) await followNotify(storage).catch(error => log('notify', 'Always on did not follow the new address', {error: error.message}));
    return result;
  }
  // The code from the e-mail, for an address another install already uses (lib/email-join.js), and a new code. Neither the code nor the address is logged.
  ipcMain.handle('notifyJoinAgain', async () => {
    if (DEMO) return {ok: true};
    const result = await join.again(storage);
    log('notify', result.ok ? 'join code sent again' : 'join code not sent again', {error: result.error || ''});
    return notificationReply(result);
  });
  ipcMain.handle('notifyJoin', async (_, code, {stop = null} = {}) => {
    if (DEMO) return stop ? {ok: true} : {ok: false, error: '', choose: demoOthers()};
    const result = await join.enter(storage, code, globalThis.fetch, {stop});
    if (result.choose) log('notify', 'the address has other installs: the person is asked', {installs: result.choose.installs.length, full: result.choose.full});
    return result.choose ? result : saved(result, stop?.length ? 'joined with a code, others stopped' : 'joined with a code');
  });
  ipcMain.handle('notifySave', async (_, choice) => {
    if (DEMO) return {ok: true};
    const result = await join.saveOrJoin(storage, {...(choice || {}), consentVia: undefined, consentGiven: undefined});
    void phoneTelegram.settle(storage).catch(() => {});   // Telegram or e-mail off: the key goes from our server
    void dailyChoiceSaved();   // e-mail off: our site forgets the daily list now
    return saved(result, (choice?.by || []).join(','), !!choice?.email);
  });
  // What follows a save from the Notifications card, by a switch, the address or a code.
  async function saved(result, by, email = true) {
    log('notify', result.ok ? 'saved' : 'not saved', {by, email, error: result.error || ''});
    if (result.ok) {   // Always on, when on, follows a changed address or news choice (#1711: one shared e-mail)
      const moved = await followNotify(storage).catch(error => ({ok: false, error: error.message}));
      if (moved.moved || !moved.ok) log('notify', moved.ok ? 'Always on follows the new address' : 'Always on did not follow the new address', {error: moved.error || ''});
      if (!moved.ok) return {...result, warning: 'Saved, but Always on still sends to your old address. Try again in a moment.'};
    }
    return notificationReply(result);
  }
}
