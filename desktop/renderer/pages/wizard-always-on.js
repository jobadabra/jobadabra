// Always on in the setup wizard: one light switch row on the strategy screen's finish bar, ON by default, and the yes folded into "Go to my jobs".
// Owner, 15 Dec 2026 ("we should have this setting in the wizard, being on/enabled by default" · "the user should be aware we're activating this" ·
// "Shouldn't complicate/clutter the wizard setup more than it is right now"): one title, one line with the address inline, one line beside the button.
// Guard: test/unit/renderer/wizard-always-on.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {turnOnAsked} from '../cloud-consent-ask.js';
import {turnedOnText, validEmail} from '../hosted-suggestion.js';
import {NO_PLACE} from '../targets.js';
import {LINK as PROTECT} from '../always-on-protect-words.js';
import {openProtect} from './always-on-protect.js';

const $ = id => document.getElementById(id);
// A small link inside the row's sentence (not a button: it reads as part of the line).
function inlineLink(text, run) {
  const link = Object.assign(el('a', 'setup-always-on-link', text), {href: '#'});
  link.addEventListener('click', event => { event.preventDefault(); run(); });
  return link;
}

/** The switch row, built once before the finish button: the switch, "Always on", one line with the address (or a small field when the CV gave none) and "How we protect your data". pilot: injectable for tests. */
export async function buildRow(bar = $('setup-finish'), {pilot = window.pilot} = {}) {
  if (!bar || $('setup-always-on')) return;
  const now = await pilot.hostedState();
  if (!now?.available || now.on || !(now.canRun || now.canGetKey) || $('setup-always-on')) return;   // our servers off for this build, or on already: nothing to offer
  const toggle = Object.assign(el('input'), {type: 'checkbox', id: 'setup-always-on-on', checked: true});
  toggle.setAttribute('aria-label', t('helperMore.hostedWizardTitle'));
  const knob = el('span', 'switch', toggle); knob.append(el('span'));
  // The address read from the CV (the CV step's e-mail switch reads the same one): shown inline with "change"; none: a small field in the same line.
  const address = (await pilot.emailConsentView?.().catch(() => null))?.address || '';
  const input = Object.assign(el('input', 'setup-always-on-email'), {type: 'email', id: 'setup-always-on-email', value: address, placeholder: t('helperMore.hostedWizardEmail'), autocomplete: 'email'});
  input.setAttribute('aria-label', t('helperMore.hostedEmailQuestion'));
  const line = el('span', 'muted small setup-always-on-line', `${t('helperMore.hostedWizardLine')} `);
  if (address) {
    const shown = el('span', '', `${t('helperMore.hostedWizardTo', {email: address})} · `);
    input.hidden = true;
    shown.append(inlineLink(t('helperMore.hostedWizardChange'), () => { shown.hidden = true; input.hidden = false; input.focus(); }));
    line.append(shown);
  }
  line.append(input, ' · ', inlineLink(PROTECT, openProtect));
  const words = el('span'); words.append(el('span', '', t('helperMore.hostedWizardTitle')), line);
  const row = el('div', 'switch-row', knob); row.id = 'setup-always-on'; row.append(words);
  const options = el('div', 'setup-options'); options.id = 'setup-options';   // the two switches stacked, the finish button beside them
  // The yes, in one line beside "Go to my jobs" while the switch is on: that press is the person's own act (owner, 15 Dec 2026: no extra step).
  const agree = el('p', 'muted small setup-always-on-agree', t('helperMore.hostedWizardAgree')); agree.id = 'setup-always-on-agree';
  const go = el('div', 'setup-go'); go.id = 'setup-go';
  bar.querySelector('#finish').before(options, go);
  options.append(...[$('setup-ready')].filter(Boolean), row);
  go.append(agree, $('finish'));
  toggle.addEventListener('change', () => { agree.hidden = !toggle.checked; });
}

/**
 * At Finish ("Go to my jobs"): the wizard asked, so no update pop-up comes later (lib/always-on-moments.js 'update'). Switched off: an explicit no (`skipped`, never asked again).
 * On with an address: the press was the yes (the line beside the button said what it agrees to), so the consent version is answered without a second dialog.
 * No valid address: it waits (off, not a no), and the first-search moment asks with its e-mail field. A turn-on that failed says so; the first-search moment is its second chance too.
 * -> 'on' | 'off' | 'no-address' | 'failed'. say: the window's toast, handed in by the caller (importing startup.js here closes an import cycle); pilot, turnOn: injectable for tests.
 */
export async function finishAlwaysOn({pilot = window.pilot, picked = $('setup-always-on-on')?.checked ?? null, typedEmail = $('setup-always-on-email')?.value,
  turnOn = given => turnOnAsked(given, {ask: async () => true}), say = () => {}} = {}) {
  // Recorded first and always, the row shown or not: this install went through the wizard, so the pop-up for installs set up before it never comes (Claude review of #4786).
  await pilot.hostedMomentShown('update');
  if (picked === null) return 'off';   // the row was not offered (our servers off for this build): nothing asked
  if (!picked) { await pilot.hostedOff(); return 'off'; }
  const email = String(typedEmail ?? '').trim();
  if (!validEmail(email)) return 'no-address';   // waiting: nothing starts without an address, and the first-search moment asks again with its field
  const done = await turnOn({email});
  if (done?.cancelled) { await pilot.hostedOff(); return 'off'; }
  // Why (15 Dec 2026, Claude review of #4786): a failed turn-on after the person agreed must not be silent; the first search that finds jobs offers it again.
  if (!done?.ok) { say(t('pagesFocusReports.alwaysOn'), done?.error || t('helperMore.hostedFailed'), NO_PLACE.itself, 'warn'); return 'failed'; }
  say(t('pagesFocusReports.alwaysOn'), await turnedOnText(email), NO_PLACE.itself, 'good');
  window.dispatchEvent(new Event('hosted-changed'));
  window.dispatchEvent(new Event('always-on-turned-on'));
  return 'on';
}
