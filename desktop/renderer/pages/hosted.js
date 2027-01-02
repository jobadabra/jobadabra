// Always on "on our servers": the Settings card, its status, and the actions to turn it on, export or delete the held data.
// The words and states are renderer/hosted-words.js; the data calls are lib/hosted-search.js. Never "GitHub", "container" or dollars here. Guard: test/unit/main/hosted-search.test.js, test/unit/renderer/hosted-words.test.js.
import {finalText} from '../../i18n/final-pages.js';
import {pressGetPro} from './pro-press.js';
import '../../i18n/screens-pages.js';
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el, tile} from '../components.js';
import {$, message, show} from './core.js';
import {settingDone} from '../setting-save.js';
import {shared} from './shared.js';
import {keepPress, pressWhile} from './activity-visits.js';
import {openSetting} from './settings.js';
import {model} from '../hosted-words.js';
import {mountChoice} from './always-on-choice.js';
import {READ, followAlwaysOn, readAlwaysOn} from './always-on-state.js';
import {turnOnAsked} from '../cloud-consent-ask.js';
import {offerStore} from '../store-ask-once.js';
import {askConsentOnce} from './hosted-email-ask.js';
import {consentRow, drawConsent, offerConsent, tellRefusedRun, uncheckedLine} from './cloud-consent.js';
import {mountDeviceOnly} from '../always-on-device-only.js';
import {mountMove, moveRuns} from '../move-data.js';
import {bindAddress, mountDevices, signInWaits} from '../account-devices.js';
import {onSettingsPage} from './open-hooks.js';
import {CHANGED, mayGo, WORDS} from './store-kept.js';

const button = (id, label, cls) => { const node = el('button', cls, label); node.id = id; return node; };

// Why (14 Dec 2026, live test): turning off asks our servers for what they sent, then deletes; for 10 seconds or more nothing on the screen said so, and the button could be pressed again.
const working = (id, work) => { keepPress(id, $(id)); return pressWhile(id, '', work); };
// A delete that may take the server copy too asks first (store-kept.js mayGo). Working from the press on, so a second press never asks or deletes twice. -> what `work` answered, or null when the person kept it.
const asked = (id, title, yes, work) => working(id, async () => (await mayGo(title, yes) ? work() : null));

// A moved account: "Turn off" stops what runs by itself and keeps the data (lib/hosted-search.js stopRuns), so the button says no "delete" and asks nothing.
let movedAccount = false;   // read with the card, so the press answers at once; the main process decides again what Turn off does
const turnOffKept = refresh => working('hosted-turn-off', async () => {
  const done = await window.pilot.hostedOff();
  settingDone({...done, error: done.error || t('pagesPlans.turnOffFailed')}, {done: t('pagesMoveData.offKept'), target: {card: 'hosted'}});
  await refresh(); window.dispatchEvent(new Event(CHANGED));
});

// Settings: the card, built once; draw(model) shows one of its states.
export function mountCard() {
  if ($('setting-hosted')) return;
  const card = el('div', 'aon-way'); card.id = 'setting-hosted';   // a part of the card "When your Mac is off" (index.html)
  // Rows, never one squeezed line (owner, 17 Oct 2026): 1 icon + status at full width, 2 the buttons. All solid, in one row: a text-only link under a button looked
  // misaligned and broken (owner, 27 Oct 2026: "let's have always just solid buttons in the app"; docs/rules/desktop-ui.md).
  const row = el('div', 'aon-status'), info = el('div', 'aon-text'), status = el('p', 'muted small'); status.id = 'hosted-status';
  const held = el('p', 'muted small'); held.id = 'hosted-held';   // when the profile was last copied to our servers, or deleted (owner, 27 Oct 2026)
  info.append(status);
  const main = el('div', 'aon-actions');
  main.append(button('hosted-get-pro', finalText('nav32'), 'primary'), button('hosted-turn-on', t('pagesPlans.turnOnAlways'), 'secondary'), button('hosted-resume', t('pagesPlans.resumeAlways'), 'secondary'));
  row.append(info, main);
  // What removes data stands alone at the foot of the card, the red outline (owner, 27 Oct 2026; 2 Jan 2027: apart from the harmless buttons).
  const apart = el('div', 'aon-apart'); apart.id = 'hosted-apart';
  apart.append(held, button('hosted-turn-off', t('pagesPlans.turnOffDelete'), 'danger-outline'), button('hosted-delete', t('pagesPlans.deleteServerData'), 'danger-outline'));
  // The address and its button go into "More" (always-on-choice.js); the copy of the data to where the data is (Data & backup).
  const mail = el('div', 'aon-row'), who = el('div', 'aon-text'), address = el('b'), change = el('div', 'aon-actions'); mail.id = 'hosted-email-row'; address.id = 'hosted-address';
  who.append(address); change.append(button('hosted-change-email', t('pagesPlans.changeEmail'), 'secondary')); mail.append(tile('mail', 'neutral'), who, change);
  $('store-actions')?.append(button('hosted-download', t('pagesPlans.downloadData'), 'secondary'));
  // No e-mail field of its own (#1711, owner 27 Oct 2026: one shared e-mail): the address and the news choice are Notifications', a button goes there.
  const msg = el('p', 'message'); msg.id = 'hosted-set-message';
  const result = el('div', 'step-field', msg);   // .step-field hides its empty message: no blank space under the card
  card.append(row, consentRow(), result);
  $('setting-cloud').after(card);
  card.after(mail, apart);
  const turnOn = async () => {
    const done = await turnOnAsked({});   // main uses the Notifications address and news choice (lib/hosted-email.js)
    if (!done.cancelled) settingDone({...done, error: done.error || t('pagesPlans.turnOnFailed')}, {done: t('pagesFocusReports.alwaysOn'), target: {card: 'hosted'}});
    refresh();
    return done.ok;
  };
  const toNotify = () => { openSetting('notify'); setTimeout(() => $('notify-address')?.focus(), 120); };
  $('hosted-turn-on').addEventListener('click', async () => {
    if (shared.hosted && !hostedAddress(shared.hosted)) await refresh().catch(() => {});   // a screen may have saved it and told nobody
    if (await askConsentOnce(card, refresh)) return;   // the e-mail line, once (pages/hosted-email-ask.js)
    if (shared.hosted && !hostedAddress(shared.hosted)) toNotify(); else if (await turnOn()) window.dispatchEvent(new Event('always-on-turned-on'));   // the one question about what it opened (pages/always-on-confirm.js)
  });
  $('hosted-change-email').addEventListener('click', toNotify);
  $('hosted-get-pro').addEventListener('click', pressGetPro);
  $('hosted-resume').addEventListener('click', turnOn);
  // `done.kept`: something agreed to after the press stayed on our servers, so "Deleted" is never said; the card, read again, says what is there.
  const whose = done => done.left ? t('pagesServerCopy.removedThere') : done.stored && t('pagesServerCopy.leftThere');   // taken off the account, or moved to another: nothing there was deleted (lib/account-move.js)
  $('hosted-turn-off').addEventListener('click', async () => {
    if (movedAccount) return turnOffKept(refresh);   // nothing is deleted, so nothing is asked
    const done = await asked('hosted-turn-off', WORDS.offAsk, t('pagesPlans.turnOffDelete'), () => window.pilot.hostedOff()); if (!done) return; if (!done.kept) settingDone({...done, error: done.error || whose(done) || t('pagesPlans.turnOffFailed')}, {done: t(done.stays ? 'pagesMoveData.offKept' : 'pagesPlans.alwaysOffDeleted'), body: uncheckedLine(done), target: {card: 'hosted'}}); refresh(); window.dispatchEvent(new Event(CHANGED)); });
  $('hosted-delete').addEventListener('click', async () => {
    const done = await asked('hosted-delete', WORDS.allAsk, t('pagesPlans.deleteServerData'), () => window.pilot.hostedDelete());
    if (!done) return;
    if (!done.kept) settingDone({...done, error: done.error || whose(done) || t('pagesPlans.deleteFailed')}, {done: done.nothing ? t('pagesPlans.noServerData') : t('pagesPlans.serverDeleted'), body: uncheckedLine(done), target: {card: 'hosted'}});
    refresh(); window.dispatchEvent(new Event(CHANGED));
  });
  $('hosted-download')?.addEventListener('click', async () => { const done = await window.pilot.hostedExport(); if (!done.cancelled) { message('store-message', done.ok ? t('pagesCommon.saved') : done.error || t('pagesPlans.saveFailed'), done.ok ? 'ok' : 'bad'); show($('store-message'), true); } });
  followAlwaysOn();
  window.addEventListener(READ, paint);
  refresh();
}

// One state of the card (model from renderer/hosted-words.js), also what the screenshots draw for every state.
export function draw(view, email = '') {
  $('hosted-status').textContent = view.line;
  $('hosted-turn-on').textContent = view.button === 'email' ? t('pagesPlans.addEmail') : t('pagesPlans.turnOnAlways');
  show($('hosted-turn-on'), view.button === 'on' || view.button === 'email');
  show($('hosted-resume'), view.button === 'resume');
  show($('hosted-get-pro'), view.button === 'pro');
  $('hosted-address').textContent = email;
  show($('hosted-email-row'), !!email && view.button !== 'email' && view.state !== 'unsure');
  show($('hosted-turn-off'), view.off); if ($('hosted-download')) show($('hosted-download'), view.download); show($('hosted-delete'), !!view.erase);
  void window.pilot.serverDataKept?.().then(kept => { movedAccount = !!kept; const press = $('hosted-turn-off'); if (press) press.textContent = t(kept ? 'helperMore.turnOff' : 'pagesPlans.turnOffDelete'); });
  $('hosted-held').textContent = view.held || ''; show($('hosted-held'), !!view.held);
}
const hostedAddress = now => now.email || now.shared || '';

/** Reads the state again; the card and every other part that shows it are drawn from the answer (pages/always-on-state.js). */
export const refresh = readAlwaysOn;

function paint() {
  const now = shared.hosted;
  drawConsent(!!now.on);
  if ($('hosted-status')) draw(model(now, now.schedule, new Date(), now.shared, shared.hostedMail), hostedAddress(now));
}

// Why (2 Jan 2027): asked only when the window loaded, the sign-in and the move button stayed away until a reload. Asked again each time the page opens, never while a move runs or a mailed code is waited for.
let asking = false;
/** Reads the sign-in row and the move row from the main process again and draws them. Does nothing while a move runs, a mailed code is waited for or a read is under way. Rejects when a read fails; the rows then stay as they were. */
export async function askAccountAgain() {
  if (asking || moveRuns() || signInWaits()) return;
  asking = true;
  try {
    await mountDevices();
    if (!moveRuns()) await mountMove();
  } finally { asking = false; }
}
// Data & backup reads its older folder when it opens (settings.js): kept, and asked first.
const readBefore = onSettingsPage.data;
onSettingsPage.data = () => { readBefore?.(); askAccountAgain().catch(error => console.error('Settings · account', error)); };
bindAddress(() => (shared.hosted ? hostedAddress(shared.hosted) : ''));

/** Mount the Always on Settings card and subscribe to its status refreshes. */
export function init() { mountCard(); mountChoice(); mountDeviceOnly(); mountMove(); mountDevices(); tellRefusedRun(); window.pilot.hostedState().then(async now => { await offerConsent(!!now.on); await offerStore(!!now.on); }).catch(() => {}); }
