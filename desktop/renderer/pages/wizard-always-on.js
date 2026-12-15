// Always on in the setup wizard: a switch on the strategy screen's finish bar, ON by default, and the one yes at Finish.
// Owner, 15 Dec 2026 ("we should have this setting in the wizard, being on/enabled by default" · "the user should be aware we're activating this"), asked via AskUserQuestion:
// "Yes, build it (Recommended)": a ticked box is not a yes (EU: Planet49, GDPR recital 32), so Finish opens the existing consent question once and only Agree turns it on.
// Guard: test/unit/renderer/wizard-always-on.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {turnOnAsked} from '../cloud-consent-ask.js';
import {turnedOnText, validEmail} from '../hosted-suggestion.js';
import {emailField} from '../hosted-step-parts.js';
import {HELPER} from '../hosted-words.js';
import {NO_PLACE} from '../targets.js';
import {LINK as PROTECT} from '../always-on-protect-words.js';
import {openProtect} from './always-on-protect.js';

/** The switch row, built once before the finish button: switch, name, one line, the e-mail it uses, and "How we protect your data". pilot: injectable for tests. */
export async function buildRow(bar = document.getElementById('setup-finish'), {pilot = window.pilot} = {}) {
  if (!bar || document.getElementById('setup-always-on')) return;
  const now = await pilot.hostedState();
  if (!now?.available || now.on || !(now.canRun || now.canGetKey) || document.getElementById('setup-always-on')) return;   // our servers off for this build, or on already: nothing to offer
  const toggle = Object.assign(el('input'), {type: 'checkbox', id: 'setup-always-on-on', checked: true});
  toggle.setAttribute('aria-label', t('helperMore.hostedWizardTitle'));
  const knob = el('span', 'switch', toggle); knob.append(el('span'));
  const more = el('button', 'secondary with-icon setup-always-on-more', icon('shield'));
  more.type = 'button'; more.append(PROTECT); more.addEventListener('click', openProtect);
  // The address it uses, read from the CV (the CV step's e-mail switch reads the same one) and editable here; empty: Always on waits, and says so (owner, 15 Dec 2026: "ask their email … on the wizard").
  const view = await pilot.emailConsentView?.().catch(() => null);
  const field = emailField('setup-always-on-email'), input = field.querySelector('input'), hint = field.querySelector('.field-hint');
  input.value = view?.address || '';
  const paint = () => { hint.textContent = validEmail(input.value.trim()) ? HELPER : t('helperMore.hostedWizardWaiting'); };
  input.addEventListener('input', paint); paint();
  const words = el('span'); words.append(el('span', '', t('helperMore.hostedWizardTitle')), el('span', 'muted small', t('helperMore.hostedWizardText')), field, more);
  const row = el('div', 'switch-row', knob); row.id = 'setup-always-on'; row.append(words);
  const options = el('div', 'setup-options'); options.id = 'setup-options';   // the two switches stacked, the finish button beside them
  bar.querySelector('#finish').before(options);
  options.append(...[document.getElementById('setup-ready')].filter(Boolean), row);
}

/**
 * At Finish: the wizard asked, so no update pop-up comes later (lib/always-on-moments.js 'update'). Switched off: an explicit no (`skipped`, never asked again).
 * On: the consent question opens once with the row's address; Agree turns Always on on, Cancel is a no too. No valid address: it waits (off, not a no), and the first-search moment asks with its e-mail field.
 * A turn-on that failed says so; the first-search moment is its second chance too.
 * -> 'on' | 'off' | 'no-address' | 'failed'. say: the window's toast, handed in by the caller (importing startup.js here closes an import cycle); pilot, turnOn: injectable for tests.
 */
export async function finishAlwaysOn({pilot = window.pilot, picked = document.getElementById('setup-always-on-on')?.checked ?? null, typedEmail = document.getElementById('setup-always-on-email')?.value, turnOn = turnOnAsked, say = () => {}} = {}) {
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
