// The drawer's outcome controls for a session whose Submit was pressed and never confirmed.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {sessionDay} from '../session-time.js';

const word = (key, values) => t(`pagesApplying.${key}`, values);
/** The recorded attempt and the sent day (as before, the day it was opened), for the drawer's text (owner, 21 Dec 2026: the footer has buttons only); the caller keeps the one it drew, so an edit survives redraws. */
export function sentDay(item) {
  const today = sessionDay(Date.now()), field = el('label', 'ss-sent-on');
  const input = Object.assign(el('input'), {type: 'date', id: 'ss-sent-day', max: today});   // a date control, not a text box (test/guards/rules/text-fields.test.js)
  input.setAttribute('value', sessionDay(item.startedAt) || today);
  field.append(el('span', 'muted small', word('sentOn')), input);
  const attempt = sessionDay(item.background?.submittedAt) || word('unknownDate');
  const line = el('div');
  line.append(el('p', 'rich-p muted small', word('attemptedOn', {date: attempt})), field);
  return line;
}
/** The two ways to record a verified outcome, as #ss-actions' buttons: two equal answers, neither the yellow one. The day is read when the person confirms it was sent. */
export function sentQuestion(on) {
  const chosen = () => document.getElementById('ss-sent-day')?.value || sessionDay(Date.now());
  return [
    actionButton(word('confirmedSent'), 'secondary', () => on.sent(chosen()), 'check'),
    actionButton(word('confirmedNotSent'), 'secondary', () => on.notSent()),
  ];
}
