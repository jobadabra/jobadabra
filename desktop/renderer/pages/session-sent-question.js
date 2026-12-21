// The drawer's outcome controls for a session whose Submit was pressed and never confirmed.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {sessionDay} from '../session-time.js';

const word = (key, values) => t(`pagesApplying.${key}`, values);
const recording = new WeakSet();

/** Show the recorded attempt date and keep the empty date control hidden until the user confirms it was sent. */
export function sentDay(item) {
  const field = el('label', 'ss-sent-on');
  const input = Object.assign(el('input'), {type: 'date', id: 'ss-sent-day', max: sessionDay(Date.now()), required: true});
  field.hidden = true;
  field.append(el('span', 'muted small', word('sentOn')), input);
  const attempted = sessionDay(item.background?.submittedAt) || word('unknownDate');
  const line = el('div', 'ss-sent-verification');
  line.append(el('span', 'muted small', word('attemptedOn', {date: attempted})), field);
  return line;
}

/** Keep outcome buttons in the footer. Confirm first, then record the date the person enters. */
export function sentQuestion(on) {
  const confirm = async () => {
    const input = document.getElementById('ss-sent-day');
    const field = input?.parentNode;
    if (!field || recording.has(input)) return;
    if (field.hidden) { field.hidden = false; input.focus(); return; }
    const chosen = input.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(chosen) || chosen > input.max) { input.reportValidity?.(); input.focus(); return; }
    recording.add(input);
    try { await on.sent(chosen); } finally { recording.delete(input); }
  };
  return [
    actionButton(word('confirmedSent'), 'secondary', confirm, 'check'),
    actionButton(word('confirmedNotSent'), 'secondary', () => on.notSent()),
  ];
}
