// Settings → Gmail with an app password (owner, 8 Dec 2026: "IMAP + app password (Recommended)"; plan docs/superpowers/plans/2026-12-08-gmail-imap.md 2/4): the card's state,
// its dialog (an app password, paste and test; 2-Step Verification only when Google refuses App passwords), how the app password is protected, each failure in plain words, and Disconnect. The window keeps no app password: it is handed
// once to the app's Test (lib/gmail-imap-handlers.js), which keeps it in this computer's secret store only after a sign-in worked. Guard: test/unit/renderer/gmail-imap.test.js.
// Since 11 Dec 2026 the app answers `via: 'truto'` (lib/gmail-truto.js GMAIL_THROUGH_TRUTO; the card approved by the owner, "Ship as shown (Recommended)"): Connect Gmail opens
// Google's sign-in through Truto in the person's browser, the button becomes Cancel while it waits, and Test and Disconnect show once connected (Test: owner, 12 Dec 2026). The app-password dialog stays, unused.
import {t} from '../../i18n/index.js';
import {$, message} from './core.js';
import {settingDone} from '../setting-save.js';
import {disconnectWords, failureWords, trutoTestWords} from '../gmail-imap-words.js';
import {setGmailConnected} from './gmail-offer.js';

// What the card needs from its page, given by bindGmail (pages/connections.js): the red way out and the service cards' noteCheck (no import back, no cycle).
const page = {wayOut: null, noteCheck: () => {}, truto: false, waiting: false, turn: 0};
const TRUTO_FAILURES = new Set(['site', 'browser', 'timeout', 'cancelled', 'account']);

/** Draw the card from the app's state; tells the service cards above (settings.js noteCheck). Resolves {connected, email}. */
export async function showGmail() {
  const gmail = await window.pilot.gmailStatus().catch(() => ({connected: false}));
  page.truto = gmail.via === 'truto';
  $('gmail-status').textContent = gmail.connected ? t('pagesGmailImap.connectedAs', {email: gmail.email}) : t('pagesCommon.notConnected');
  $('gmail-status').classList.toggle('on', !!gmail.connected);
  if (page.truto) drawTruto(gmail.connected);
  else $('gmail-connect').textContent = t(gmail.connected ? 'pagesGmailImap.change' : 'pagesGmailImap.connect');
  $('gmail-more').hidden = !gmail.connected || !page.wayOut;
  $('gmail-more').replaceChildren(...(gmail.connected && page.wayOut ? [page.wayOut(t('pagesFinalLabels.disconnectGmail'), disconnect)] : []));
  if (gmail.connected && !$('gmail-address').value) $('gmail-address').value = gmail.email;
  page.noteCheck({gmail: {connected: !!gmail.connected, email: gmail.email || ''}});
  setGmailConnected(gmail.connected, page.truto);   // the Suggestions card and ⌘K follow (pages/gmail-offer.js)
  return gmail;
}

/** The Truto card's words and button: Connect Gmail (primary) when not connected, Cancel while the browser is open, Test and Disconnect once connected. */
function drawTruto(connected) {
  $('gmail-note').textContent = t('pagesGmailTruto.note');
  $('gmail-security').dataset.tip = t('pagesGmailTruto.securityText');
  $('gmail-security').setAttribute('aria-label', `${t('pagesGmailImap.security')}: ${t('pagesGmailTruto.securityText')}`);
  $('gmail-connect').hidden = connected && !page.waiting;
  $('gmail-connect').className = page.waiting ? 'secondary' : 'primary';
  $('gmail-again').hidden = !page.waiting;
  $('gmail-test').hidden = !connected || page.waiting;   // Test beside Disconnect once connected (owner, 12 Dec 2026)
  $('gmail-connect').textContent = t(page.waiting ? 'pagesGmailTruto.cancel' : 'pagesGmailImap.connect');
}

/** Connect Gmail through Truto: the browser opens on Google's sign-in; the app takes the connection by itself (lib/gmail-truto.js). A second press while waiting cancels. */
async function connectTruto() {
  if (page.waiting) { window.pilot.gmailConnectCancel().catch(() => {}); return; }
  await openTruto();
}

/** Opens the browser page and waits for its answer. Pressed again while waiting ("Open the page again": the tab was closed, or the browser showed nothing), it starts
 * over with a new page: the app ends the earlier wait, and only the newest one draws. */
async function openTruto() {
  const turn = ++page.turn;
  page.waiting = true;
  drawTruto(false);
  message('gmail-message', t('pagesGmailTruto.waiting'), 'waiting');
  const answer = await window.pilot.gmailConnect({}).catch(error => ({ok: false, error: error.message}));
  if (turn !== page.turn) return;
  page.waiting = false;
  if (answer?.ok) message('gmail-message', t('pagesGmailTruto.connected', {email: answer.email}), 'ok');
  else message('gmail-message', TRUTO_FAILURES.has(answer?.code) ? t(`pagesGmailTruto.${answer.code}`) : answer?.error || t('pagesGmailTruto.failed'), answer?.code === 'cancelled' ? '' : 'error');
  showGmail().catch(() => {});
}

/** Test through Truto: the engine reads the address and one page of the last 7 days' mail; the card says how many, or why not. */
async function testTruto() {
  const button = $('gmail-test');
  if (button.disabled) return;
  button.disabled = true;
  message('gmail-message', t('pagesGmailTruto.testing'), 'waiting');
  const answer = await window.pilot.gmailTest().catch(error => ({ok: false, error: error.message}));
  button.disabled = false;
  message('gmail-message', trutoTestWords(answer), answer?.ok ? 'ok' : 'error');
}

/** Show the 2-Step Verification step (hidden at first: App passwords is one Google sign-in; owner, 9 Dec 2026: "Start at App passwords (Recommended)"). */
function showTwoStep() {
  $('gmail-two-step').hidden = false;
  $('gmail-no-two-step').hidden = true;
}

function openDialog() {
  $('gmail-password').value = '';
  message('gmail-imap-message', '');
  $('gmail-imap-dialog').showModal();
  ($('gmail-address').value ? $('gmail-password') : $('gmail-address')).focus();
}

async function test() {
  const go = $('gmail-imap-go');
  if (go.disabled) return;
  go.disabled = true;
  message('gmail-imap-message', t('pagesGmailImap.testing'), 'waiting');
  const answer = await window.pilot.gmailConnect({address: $('gmail-address').value.trim(), password: $('gmail-password').value})
    .catch(error => ({ok: false, error: error.message}));
  go.disabled = false;
  if (!answer?.ok) {
    if (answer?.code === 'password') showTwoStep();   // Gmail refused the app password: 2-Step Verification may be off
    message('gmail-imap-message', failureWords(answer), 'error');
    return;
  }
  $('gmail-password').value = '';
  $('gmail-imap-dialog').close();
  message('gmail-message', t('pagesGmailImap.connected', {email: answer.email}), 'ok');
  showGmail().catch(() => {});
}

async function disconnect() {
  message('gmail-message', t('pagesConnections.disconnecting'), 'waiting');
  const answer = await window.pilot.gmailDisconnect().catch(error => ({ok: false, error: error.message}));
  const words = page.truto ? 'pagesGmailTruto' : 'pagesGmailImap';
  message('gmail-message', '');
  const said = disconnectWords(answer, words, page.truto);
  settingDone({ok: !!answer?.ok, error: said}, {done: said, target: {card: 'gmail'}});
  showGmail().catch(() => {});
}

/** Start-up (pages/connections.js init, which gives `wayOut` and `noteCheck`): the card's button, the dialog's links to Google's own pages, Test, and Enter in a field. */
export function bindGmail({wayOut, noteCheck}) {
  Object.assign(page, {wayOut, noteCheck});
  $('gmail-connect').addEventListener('click', () => (page.truto ? connectTruto() : openDialog()));
  $('gmail-again').addEventListener('click', openTruto);
  $('gmail-test').addEventListener('click', testTruto);
  $('gmail-imap-go').addEventListener('click', test);
  $('gmail-no-two-step').addEventListener('click', showTwoStep);
  // How the app password is kept (owner, 9 Dec 2026: "Put an icon with a tooltip."): the shield's words, on hover or keyboard focus (style.css .tip).
  const shield = $('gmail-security');
  shield.dataset.tip = t('pagesGmailImap.securityText');
  shield.setAttribute('aria-label', `${t('pagesGmailImap.security')}: ${t('pagesGmailImap.securityText')}`);
  $('gmail-imap-dialog').addEventListener('click', event => {
    const url = event.target.closest('[data-open-url]')?.dataset.openUrl;
    if (url && /^https:\/\//.test(url)) window.pilot.openExternal(url);
  });
  // Why: the form's first button is the close icon, so the browser's own Enter would close the dialog instead of testing.
  for (const id of ['gmail-address', 'gmail-password']) $(id).addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); test(); } });
}
