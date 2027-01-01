// Settings → Notifications ("Tell me by"): e-mail, app notifications, Telegram, any mix, plus the address and how often the digest comes. Product news is its own card (mail-switches.js), never a tick here.
// Its own Settings tab after Automation (owner, 3 Nov 2026: "Notifications should be a separate tab in Settings. Not inside Automations"); saves at once like Automation. The choice and the address live in lib/notify-channel.js; the engine and the Always on repo follow it. The words (why a switch does nothing) are
// renderer/notify-words.js; guard test/unit/renderer/notify-choice.test.js.
import {channelNames} from '../settings-final-words.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$} from './core.js';
import {shared} from './shared.js';
import {notes} from '../notify-words.js';
import {openSetting} from './settings.js';
import {forgetEmailState} from './setup-email-card.js';
import {plainError} from '../run-warnings.js';
import {turnOnAfterJoin} from './joined-always-on.js';
import {addressToSave} from '../email-consent-choice.js';
import {bindMailSwitches, showMailSwitches} from './mail-switches.js';
import {settingMailed, settingRefused, settingSaved} from '../setting-save.js';

const BOXES = {email: 'notify-email', app: 'notify-app', telegram: 'notify-telegram'};
const PLACE = {card: 'notify'};   // where a click on this card's pop-ups leads
let busy = false;

// A save's result is a pop-up (setting-save.js); the card's own line holds only what stays true: offline, a lost bot (notify-words.js notes).
export async function showNotify() {
  const state = await window.pilot.notifyState().catch(() => null);
  if (!state) return;
  if (shared.state) Object.assign(shared.state, {notifyBy: state.by, settings: {...shared.state.settings, notifyBy: state.chosen}});   // Connections and the Actions header follow the choice at once
  for (const [name, id] of Object.entries(BOXES)) $(id).checked = state.by.includes(name);
  // Why (5 Nov 2026, co review; 13 Dec 2026): the value is only an address the person chose (saved, or waiting for its e-mailed code); the CV's is only offered, as the placeholder: as the value every auto-save of another switch sent it to our site without consent.
  // Switching e-mail on with the field empty uses it (bindNotify): that switch is the consent (lib/email-consent.js).
  $('notify-address').value = state.join || state.email || '';
  const offered = state.join || state.email ? '' : (await window.pilot.emailConsentView().catch(() => null))?.address || '';
  $('notify-address').placeholder = offered || 'you@example.com';
  $('notify-address').dataset.offered = offered;
  $('notify-cadence').value = state.cadence || 'daily';
  $('notify-telegram').disabled = !state.telegram;
  const said = notes(state);
  $('notify-telegram-note').textContent = said.telegram;
  $('notify-telegram-connect').hidden = state.telegram;
  $('notify-resend').hidden = !state.email || !state.reached || state.confirmed;   // unknown while the site is unreachable, and a confirmed address has nothing to confirm
  $('notify-email-note').textContent = said.email;
  $('notify-join').hidden = !said.join;
  $('notify-join-text').textContent = said.join;
  $('notify-message').textContent = plainError(said.message);
  showMailSwitches();   // the per-mail switches follow the same state (Notifications and the automations)
}

/** Binds the Notifications card once: each change saves at once and says so in a pop-up (setting-save.js). `updateRepo` (pages/connections.js) brings the Always on repository up to date after a save. Returns nothing. */
export function bindNotify({updateRepo}) {
  const save = async () => {
    if (busy) return;
    busy = true;
    try {
      const by = Object.entries(BOXES).filter(([, id]) => $(id).checked).map(([name]) => name);
      const email = addressToSave({typed: $('notify-address').value, offered: $('notify-address').dataset.offered || '', by});
      const result = await window.pilot.notifySave({by, email, cadence: $('notify-cadence').value});
      forgetEmailState();   // Overview's Email card asks again
      window.dispatchEvent(new Event('notify-changed'));   // the Suggestions card asks again
      if (result.ok) { settingSaved({body: t('pagesDynamicProfileReady.m278', {"value1": channelNames(by)}), target: PLACE}); updateRepo(); }
      else if (!result.join) settingRefused(result.error, {target: PLACE});   // a code was sent: the code field under the address says it
    } finally { busy = false; }
    await showNotify();
    if (!$('notify-join').hidden) $('notify-code').focus();
  };
  for (const id of [...Object.values(BOXES), 'notify-address', 'notify-cadence']) $(id).addEventListener('change', save);
  $('notify-telegram-connect').addEventListener('click', () => openSetting('telegram'));
  // Why (5 Nov 2026, owner): the card also lives in Always on's Test pop-up, where an address is confirmed right away; one button for both places.
  $('notify-resend').addEventListener('click', async () => {
    const sent = await window.pilot.notifyResend().catch(error => ({ok: false, error: error.message}));
    settingMailed(sent, {look: t('pagesFocusReports.checkInbox'), target: PLACE});
  });
  bindCode(updateRepo);
  bindMailSwitches(openSetting);
  window.addEventListener('notify-refresh', () => showNotify());   // the Test pop-up borrows this card and asks it to read the state again
}

/** "Send a new code" (the card's button and ⌘K): asks for another code to the awaited address and says the result in a pop-up. */
async function codeAgain() {
  const sent = await window.pilot.notifyJoinAgain().catch(error => ({ok: false, error: error.message}));
  settingMailed(sent, {look: t('pagesStrategy.sentCode'), target: PLACE});
}

// The code e-mailed to an address another install already uses (lib/email-join.js): entering it saves the choice the person had made; a refusal says why in a pop-up and the field stays.
function bindCode(updateRepo) {
  const enter = async () => {
    if (busy) return;
    busy = true;
    const result = await window.pilot.notifyJoin($('notify-code').value).catch(error => ({ok: false, error: error.message}));
    busy = false;
    if (result.choose) return window.dispatchEvent(new CustomEvent('confirm-email-choose', {detail: {code: $('notify-code').value, choose: result.choose}}));   // other profiles use the address: the pop-up asks (confirm-email.js)
    if (!result.ok) { settingRefused(result.error, {target: PLACE}); return turnOnAfterJoin(result); }
    $('notify-code').value = '';
    forgetEmailState();
    window.dispatchEvent(new Event('notify-changed'));
    await showNotify();
    settingSaved({body: $('notify-email-note').textContent, target: PLACE});
    updateRepo();
    return turnOnAfterJoin(result);
  };
  $('notify-code-go').addEventListener('click', enter);
  $('notify-code').addEventListener('keydown', event => { if (event.key === 'Enter') enter(); });
  $('notify-code-again').addEventListener('click', codeAgain);
  window.addEventListener('notify-code-again', codeAgain);   // ⌘K (pages/focus-suggestions.js): an event, as importing this page there is an import cycle
}
