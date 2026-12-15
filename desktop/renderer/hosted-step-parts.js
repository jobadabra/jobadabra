// Shared Always on e-mail field for the Focus offer; Settings uses its Notifications address. Guard: test/unit/renderer/suggestions.test.js.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {HELPER} from './hosted-words.js';

/** The shared e-mail field: label, full-width input and helper, used by Always on's Focus entry. compact: the input alone, its label read out only (the light Always on question, pages/hosted-moment.js). */
export function emailField(id, label = t('helperMore.hostedEmailQuestion'), hint = HELPER, {compact = false, placeholder = 'you@example.com'} = {}) {
  const input = Object.assign(document.createElement('input'), {type: 'email', id, placeholder, autocomplete: 'email'});
  const field = el('div', 'step-field');
  if (compact) { input.setAttribute('aria-label', label); field.append(input); return field; }
  field.append(Object.assign(document.createElement('label'), {htmlFor: id, textContent: label}), input, el('p', 'muted small field-hint', hint));
  return field;
}
