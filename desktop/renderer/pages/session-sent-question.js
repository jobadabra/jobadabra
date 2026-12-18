// The drawer's outcome controls for a session whose Submit was pressed and never confirmed.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {sessionDay} from '../session-time.js';

const word = key => t(`pagesApplying.${key}`);
/**
 * Draws the sent date and the two ways to record a verified outcome in #ss-actions.
 * The day is read when the person confirms it was sent, so an edit survives redraws.
 */
export function sentQuestion(item, on) {
  const today = sessionDay(Date.now());
  const field = el('label', 'ss-sent-on');
  const input = Object.assign(el('input'), {type: 'date', id: 'ss-sent-day', max: today});   // a date control, not a text box (test/guards/rules/text-fields.test.js)
  input.setAttribute('value', sessionDay(item.startedAt) || today);   // an attribute, not the property: the redraw compares markup
  field.append(el('span', 'muted small', word('sentOn')), input);
  const chosen = () => document.getElementById('ss-sent-day')?.value || today;
  return [
    field,
    actionButton(word('confirmedSent'), 'secondary', () => on.sent(chosen()), 'check'),
    actionButton(word('confirmedNotSent'), 'secondary', () => on.notSent()),
  ];
}
