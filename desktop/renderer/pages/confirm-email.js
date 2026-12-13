// "Confirm your e-mail": the pop-up that waits until the person pressed the link we e-mailed, or enters the 6-digit code (lib/email-join.js), and closes by itself.
// Why (13 Dec 2026, owner): "I've seen many users forget to confirm their email. Let's make sure after they provide us the email we show a popup waiting for them to confirm". It opens right after an address was saved, on any
// screen that saves one (they all send `notify-changed` or `notify-refresh`), as a reminder (pages/notify-moment.js, lib/notify-moments.js: at most once a day, 6 times in all), and from the pending row on Focus and Jobs.
// It reads the one existing status (notifyState) every 5 s while it is open, and when the person comes back to the window. Guard: test/unit/renderer/confirm-email.test.js.
import '../../i18n/screens-helpers.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$} from './core.js';
import {shared} from './shared.js';
import {toConfirm} from '../notify-words.js';
import {slot} from '../popup-slot.js';
import {settingDone, settingMailed, settingRefused} from '../setting-save.js';
import {openNotifications} from './notify-commands.js';

const PLACE = {card: 'notify'};
const LOOK_MS = 5000;
let now = null, timer = 0, known = '';
const read = () => window.pilot.notifyState().catch(() => null);
const asked = state => (state?.join ? `code:${state.join}` : `link:${state?.email || ''}:${state?.emailAt || ''}`);   // which address waits: another one opens the pop-up again
const tellOthers = () => { for (const name of ['notify-changed', 'notify-refresh']) window.dispatchEvent(new Event(name)); };

function draw(wait) {
  now = wait;
  $('confirm-email-text').textContent = t(wait.code ? 'helperState.confirmCode' : 'helperState.confirmLink', {email: wait.email});
  $('confirm-email-field').hidden = $('confirm-email-go').hidden = !wait.code;
  $('confirm-email-wait').hidden = wait.code;
  $('confirm-email-again').textContent = wait.code ? t('screenStaticAutomation.notifyCodeAgain') : t('helperState.sendLinkAgain');
}

/** Opens the pop-up for the address that waits in `state` (notifyState's answer). -> true when it opened or nothing waits any more, false while another dialog is open. `counted`: not a press of the person, so it is one of the 6. */
export async function openConfirm(state, {counted = true} = {}) {
  const dialog = $('confirm-email-dialog'), wait = toConfirm(state);
  if (!wait) return true;
  if (document.querySelector('dialog[open]')) return false;
  draw(wait);
  $('confirm-email-code').value = '';
  if (counted) await window.pilot.notifyMomentShown('confirm');
  dialog.showModal();
  clearInterval(timer);
  timer = setInterval(look, LOOK_MS);
  return true;
}

function finish() {
  const email = now.email;
  $('confirm-email-dialog').close();
  settingDone({ok: true}, {done: t('helperState.confirmDone'), body: t('helperState.confirmDoneBody', {email}), target: PLACE});
  tellOthers();
}

// One look at the status: confirmed closes it with the good news. Offline or a failed read changes nothing.
async function look() {
  if (!$('confirm-email-dialog').open || now?.code) return;
  const state = await read();
  if ($('confirm-email-dialog').open && state?.reached && state.confirmed && state.email === now.email) finish();
}

async function enter() {
  const go = $('confirm-email-go');
  if (go.disabled) return;
  go.disabled = true;
  const result = await window.pilot.notifyJoin($('confirm-email-code').value).catch(error => ({ok: false, error: error.message}));
  go.disabled = false;
  if (result.ok) finish(); else settingRefused(result.error, {target: PLACE});
}

async function again() {
  const button = $('confirm-email-again');
  button.disabled = true;
  const sent = await (now.code ? window.pilot.notifyJoinAgain() : window.pilot.notifyResend()).catch(error => ({ok: false, error: error.message}));
  button.disabled = false;
  settingMailed(sent, {look: now.code ? t('pagesStrategy.sentCode') : t('pagesFocusReports.checkInbox'), target: PLACE});
}

/** Binds the pop-up once at start and remembers which address waits already: only one saved after that opens it at once (an older one waits for its reminder). */
export async function init() {
  const dialog = $('confirm-email-dialog');
  if (!dialog) return;
  dialog.addEventListener('close', () => clearInterval(timer));
  $('confirm-email-later').addEventListener('click', () => dialog.close());
  $('confirm-email-change').addEventListener('click', async () => { dialog.close(); await openNotifications(); $('notify-address')?.focus(); });
  $('confirm-email-again').addEventListener('click', again);
  $('confirm-email-go').addEventListener('click', enter);
  $('confirm-email-code').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); enter(); } });
  window.addEventListener('focus', look);   // back from the mail app
  window.addEventListener('confirm-email-open', async () => {
    const state = await read();
    if (state?.unconfirmedStopped) await window.pilot.notifyResend().catch(() => null);   // the site stopped the mails after 14 days: only a new link starts them again
    if (toConfirm(state)) openConfirm(state, {counted: false}); else tellOthers();   // confirmed meanwhile: the row goes
  });
  const before = read().then(state => { known = asked(state); });   // events are heard from now on, judged once this is known
  const saved = async () => {
    await before;
    const state = await read();
    if (!state?.reached || asked(state) === known) return;
    known = asked(state);
    if (shared.state?.settings?.setupDone && toConfirm(state)) slot.follow({open: async () => openConfirm(await read())});   // never in setup (owner, 2 Nov 2026); after the dialog that saved it closed
  };
  window.addEventListener('notify-changed', saved);
  window.addEventListener('notify-refresh', saved);
  await before;
}
