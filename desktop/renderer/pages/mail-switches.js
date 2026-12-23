// The person's switch for each e-mail, drawn in every place that shows one: Settings → Notifications (all rows, #mail-rows; the news mails, #news-rows) and beside an automation (`[data-mail-slot="<row>"]`: Apply's rows; in Automation → Schedules the "E-mail me" column cell of Find jobs, a plain switch).
// Why (owner, 5-6 Nov 2026: "from both Automations and Notifications", "Only the person"): every place draws from ONE state read from the website (lib/mail-choices.js), so two switches for a row never disagree.
// A press is one tap with no confirm; a failed save puts the switch back and says why in a pop-up. Hidden only when the main process says so (MAIL_SWITCHES_SHOWN). Guard: test/unit/renderer/mail-switch-state.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {hostPlatform, osText} from '../../i18n/platform.js';
import {mailLabel, mailDescription} from '../../i18n/mail-labels.js';
import {$} from './core.js';
import {el} from '../components.js';
import {openPopup} from '../own-popup.js';
import {plainError} from '../run-warnings.js';
import {createMailState} from '../mail-switch-state.js';
import {settingMailed, settingRefused, settingSaved} from '../setting-save.js';

const mail = createMailState(window.pilot, () => draw(), {
  extra: row => ({address: $('notify-address')?.value || '', name: row.name}),   // a press that turns e-mail on needs the address typed in Notifications, else the main process uses the saved one or the CV's
  refused: result => { refusedToast(result); if (result.join) window.dispatchEvent(new Event('notify-refresh')); },   // a join: the address needs its e-mailed code: the Notifications card shows the field
  saved: result => { settingSaved({target: {card: 'mail'}}); if (result.addressSaved) window.dispatchEvent(new Event('notify-refresh')); },   // e-mail is on now: the Email switch and every row read the state again
});   // window.pilot is the bridge object: its methods are read at call time
// What each row says in the app, in the person's words (the website's `when` is Admin's wording: "the person's day, Mondays by default").
const WHEN = {'app-matches': t('pagesExtraLabels.newJobsNotify'), 'app-needs-you': t('pagesExtraLabels.waitingNotify'), 'app-applied': t('pagesExtraLabels.fullAutoNotify'), 'app-reminder': t('pagesExtraLabels.reminderNotify'), 'app-ready': t('pagesExtraLabels.readyNotify'), 'app-weekly': t('pagesExtraLabels.weeklyEmail'),
  'app-stopped': t('pagesExtraLabels.alwaysStopsNotify'), 'app-nothing': t('pagesExtraLabels.noMatchesNotify')};
const sentence = text => (text ? text[0].toUpperCase() + text.slice(1) : '');

/** The one line saying when a mail goes out, in the person's words (the website's `when` is Admin's wording). */
const mailLine = row => WHEN[row.id] || mailDescription(row.id, sentence(row.when));

/** The switch itself: a checkbox named for the mail, pressed through `press(id, on)`. Every place draws it with this, so the aria wording never drifts. */
function switchTrack(row, press) {
  const box = Object.assign(document.createElement('input'), {type: 'checkbox', checked: !!row.on});
  box.setAttribute('aria-label', t('pagesDynamicProfileReady.m270', {name: mailLabel(row.id, row.name)}));
  box.addEventListener('change', () => press(row.id, box.checked));
  const track = el('span', 'switch');
  track.append(box, el('span'));
  return track;
}

let openCard = () => {};   // settings.js openSetting, handed in by bindMailSwitches (imported here it would be an import cycle)
// The Notifications card with the cursor in the field the person fills in: the e-mailed code when one is awaited, else the address.
const toField = () => { openCard('notify'); ($('notify-join')?.hidden === false ? $('notify-code') : $('notify-address'))?.focus({preventScroll: true}); };
// Why (13 Dec 2026, owner: "'Add your e-mail address first.' … must offer the field or a link to it, never a dead end" · "I don't like this in-line messages.. Use toast notifications instead"): a refused switch says why in
// one pop-up, never beside the row, and a click goes to the field when the person can fill it in there (`need: 'address'`, lib/mail-choices.js; `join`: a code was e-mailed, lib/email-join.js).
function refusedToast(result) {
  const step = result.join ? t('pagesExtraLabels.enterCode') : result.need === 'address' ? t('pagesExtraLabels.addAddress') : '';
  settingRefused(result.error, {action: step ? {label: step, run: toField} : null, target: {card: 'notify'}});
}

// A form kept open on our server is mailed at once, to a confirmed address only (owner, 23 Dec 2026: nobody waits for an e-mail that never comes). The confirm mail can be asked for again right there: a lost one is no dead end.
function phoneWords(row) {
  const said = [el('span', 'muted small', t('pagesExtraLabels.waitingPhone'))];
  if (!row.confirm) return said;
  const again = Object.assign(el('button', 'secondary small-button', t('pagesExtraLabels.waitingConfirmAgain')), {type: 'button'});
  again.addEventListener('click', async () => {
    again.disabled = true;
    const sent = await window.pilot.notifyResend().catch(error => ({ok: false, error: error.message}));   // at most 1 an hour and 3 a day: the site says so in the toast
    again.disabled = false;
    settingMailed(sent, {look: t('pagesFocusReports.checkInbox'), target: {card: 'notify'}});
    if (sent?.code === 'confirmed') mail.read();   // confirmed meanwhile: the line goes
  });
  const line = el('span', 'muted small', `${t('pagesExtraLabels.waitingConfirm')} `);
  line.append(again);
  return [...said, line];
}

// The same link in Telegram too, under the row it belongs to (owner, 24 Dec 2026: "Yes, use this text"): turning it on asks first, because the bot's key then goes to our server; only the yes sends it (lib/phone-telegram.js).
async function pressTelegram(on) {
  const word = key => t(`pagesExtraLabels.${key}`);
  const yes = !on || await openPopup({title: word('telegramAskTitle'), text: osText(word('telegramAsk'), hostPlatform()), buttons: [word('telegramYes'), word('telegramNo')], glyph: 'send', popup: 'form-link-telegram'}).answer === 0;
  const done = yes ? await window.pilot.phoneTelegramSet(on).catch(() => ({ok: false})) : null;
  if (done?.ok) settingSaved({target: {card: 'mail'}}); else if (done) settingRefused(t('helperFlow.mailNotSaved'), {target: {card: 'mail'}});
  mail.read();   // the switch shows what is kept, also after "E-mail only"
}
function telegramRow({telegram}) {
  const label = el('label', 'switch-row mail-too'), words = el('span'), name = t('pagesExtraLabels.telegramToo');
  words.append(el('span', '', name), el('span', 'muted small', t('pagesExtraLabels.telegramTooWhen')));
  label.append(switchTrack({id: 'telegram', name, on: telegram.on}, (_, on) => pressTelegram(on)), words);
  return label;
}

/** One switch row: a switch, the mail's name, and the one line saying when it goes out. */
export function switchRow(row, where, press = () => {}) {
  const name = mailLabel(row.id, row.name);
  const wrap = el('div', 'mail-row');
  wrap.dataset.mailRow = row.id;
  const track = switchTrack(row, press);
  const words = el('span');
  const title = el('span', '', name);
  if (row.suggested) title.append(' ', el('span', 'ui-pill tone-info', t('pagesStrategy.suggested')));   // e-mail is not on yet: the row is off, and this is what the mode would start with
  words.append(title, el('span', 'muted small', [mailLine(row), where].filter(Boolean).join('. ').replace(/\.?$/, '.')));
  if (row.phone && row.on) words.append(...phoneWords(row));
  const label = el('label', 'switch-row');
  label.append(track, words);
  wrap.append(label);
  if (row.telegram && row.on) wrap.append(telegramRow(row));
  return wrap;
}

/** The "E-mail me" cell of a Schedules row: only the switch, no words (the column head and a tooltip say what it is). `title`: the mail's one line plus where it comes from. */
export function switchCell(row, title, press = () => {}) {
  const track = switchTrack(row, press);   // a span, not a label: the global label margin (style.css) would push the switch off the row's centre line and make the row taller
  track.title = title;
  const label = $('setting-schedule')?.querySelector('.is-head .mail-cell')?.textContent || '';   // the column's own (translated) head, shown beside the switch when the table stacks
  return [track, el('span', 'mail-cell-label', label)];
}

// Notifications' card: every row, where they come from once under the title, and the read's own words when it failed.
function drawCard(state, shown) {
  const panel = $('setting-mail');
  if (panel) panel.hidden = !!state?.hidden || !state || (state.ok && !state.rows.length);   // a read that failed stays visible with its words; a person with no rows yet has nothing to show
  const list = $('mail-rows');
  if (!list) return;
  list.replaceChildren(...(shown ? state.rows.map(row => switchRow(row, row.from === state.from ? '' : row.where, mail.press)) : []));   // a mail that comes from elsewhere than the card's line says so itself
  $('mail-pitch').hidden = !shown || state.mode !== 'mac';
  $('mail-where').textContent = shown ? state.where : '';
  $('mail-message').textContent = plainError(state && !state.ok ? state.error || '' : state?.note || '');
}

// "News from Jobadabra": the site's two news preferences, with localized labels for fixed IDs. A press is the same as a row's; hidden with the other card (MAIL_SWITCHES_SHOWN) and never drawn beside an automation.
function drawNews(state, shown) {
  const panel = $('setting-news'), list = $('news-rows');
  if (!panel || !list) return;
  const news = shown ? state.news || [] : [];
  panel.hidden = !news.length;
  list.replaceChildren(...news.map(row => switchRow(row, '', mail.press)));
}

// A Schedules `.mail-cell`: the plain switch for its row (or nothing). A cell is never `hidden`: it would leave the grid and shift Status left.
function drawCell(slot, row, state) {
  slot.replaceChildren();
  if (row) slot.append(...switchCell(row, cellTitle(row, row.where), mail.press));
}

/** The cell switch's tooltip: the mail's one line, then where it comes from. */
function cellTitle(row, where) {
  return [mailLine(row), where].filter(Boolean).join('. ');
}

// The rows beside an automation (`data-mail-slot`), the Apply card's one "where" line, and the cards of slots that have none to show. A slot that is a Schedules `.mail-cell` gets the plain switch; the table grows its "E-mail me" column only while one has a row (`has-mail`), so a hidden or unread mail state leaves the old three columns.
function drawSlots(state, shown) {
  const cells = [];
  for (const slot of document.querySelectorAll('[data-mail-slot]')) {
    const row = shown && state.rows.find(entry => entry.id === slot.dataset.mailSlot);
    if (slot.classList.contains('mail-cell')) { drawCell(slot, row, state); if (row) cells.push(row.id); continue; }
    slot.hidden = !row;
    slot.replaceChildren(...(row ? [switchRow(row, slot.closest('[data-mail-group]') ? '' : row.where, mail.press)] : []));   // a card of several rows says where once, in its lead; a row under one automation says it itself
  }
  $('setting-schedule')?.classList.toggle('has-mail', cells.length > 0);
  const applyWhere = $('apply-mail-where');
  if (applyWhere) applyWhere.textContent = shown ? state.applyWhere : '';
  for (const group of document.querySelectorAll('[data-mail-group]')) group.hidden = ![...group.querySelectorAll('[data-mail-slot]')].some(slot => !slot.hidden);
}

function draw() {
  const state = mail.state(), shown = !!state?.ok && !state.hidden;
  drawCard(state, shown);
  drawNews(state, shown);
  drawSlots(state, shown);
}

/** Reads the person's choices and draws them in every place. Safe to call often (Settings opening, a save in Notifications, Always on changing). */
export const showMailSwitches = () => mail.read();

/** Wires the Notifications card's "Turn on" and re-reads the choices when the notify state changes elsewhere. `openSetting`: the caller's opener (settings.js), passed in so this page never imports Settings (an import cycle through connections.js). Returns nothing. */
export function bindMailSwitches(openSetting) {
  openCard = openSetting;
  $('mail-turn-on')?.addEventListener('click', () => openSetting('hosted'));   // our servers, the easy way; the choice above it has the other
  window.addEventListener('notify-changed', () => showMailSwitches());   // notify-refresh reaches showNotify, which reads the rows again
}
