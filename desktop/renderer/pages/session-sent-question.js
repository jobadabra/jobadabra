// "Did you send this application?" (owner, 17 Dec 2026, mockup "Applying screen states" state 5): the drawer's answer row for a session whose Submit was pressed and never confirmed.
// The card above stays session-live.js's 'unsure' kind (its live page shows whether it went); this file draws only the row it hands to on.unsure(). Nothing here submits.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {sessionDay} from '../session-time.js';

const word = key => t(`pagesApplying.${key}`);
/**
 * The answer row: "Sent on [day]", Yes, I applied (the one primary), No, I didn't, Apply again.
 * `on` = {sent(day), notSent(), again()}: the session's own actions (session-next-step.js). The day is read when Yes is pressed, so an edit survives the
 * row's redraws (action-row.js drawActions keeps equal nodes). -> the nodes for #ss-actions.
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
    actionButton(word('yesIApplied'), 'primary', () => on.sent(chosen()), 'check'),
    actionButton(word('noIDidnt'), 'secondary', () => on.notSent()),
    actionButton(word('applyAgain'), 'secondary', () => on.again()),
  ];
}
