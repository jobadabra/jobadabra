// The drawer's outcome controls for a session whose Submit was pressed and never confirmed.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {closeDrawer} from './applying-page.js';
import {sessionDay} from '../session-time.js';

const word = (key, values) => t(`pagesApplying.${key}`, values);
const recording = new Set();   // session ids: a redraw, a second press or a reopened drawer cannot start a second, conflicting write (from 27's ny27-sent, 21 Dec 2026)
/** The day it was sent, asked only after "Yes, it was sent" (owner, 21 Dec 2026, A63/A65: "the date only after Yes"); it starts on the day the form was opened, as on main (#5068). The caller keeps the one it drew, so an edit survives redraws. */
export function sentDay(item) {
  const today = sessionDay(Date.now()), field = el('label', 'ss-sent-on');
  const input = Object.assign(el('input'), {type: 'date', id: 'ss-sent-day', max: today});   // a date control, not a text box (test/guards/rules/text-fields.test.js)
  input.setAttribute('value', sessionDay(item.startedAt) || today);
  field.hidden = true;
  field.append(el('span', 'muted small', word('sentOn')), input);
  // Why-changed: an "Attempted <date> · No confirmation received" line stood above it — the band says both, with the time of the press in its path (owner, 21 Dec 2026).
  const line = el('div');
  line.append(field);
  return line;
}
/** The two ways to record a verified outcome, and "Check later" (closes the drawer, the question stays), as #ss-actions' buttons. "Yes, it was sent" first shows the day, the next press records it; "No, it wasn't" records at once. `id`: the session. */
export function sentQuestion(id, on) {
  const record = async save => {
    if (recording.has(id)) return;
    recording.add(id);
    try { await save(); } finally { recording.delete(id); }
  };
  const confirm = async () => {
    const input = document.getElementById('ss-sent-day'), field = input?.parentNode;
    if (recording.has(id)) return;
    if (field?.hidden) { field.hidden = false; input.focus(); return; }
    const chosen = input?.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(chosen || '') || chosen > input.max) return;
    await record(() => on.sent(chosen));
  };
  return [
    actionButton(word('confirmedSent'), 'secondary', confirm, 'check'),
    actionButton(word('confirmedNotSent'), 'secondary', () => record(() => on.notSent())),
    actionButton(word('checkLater'), 'secondary', closeDrawer),
  ];
}
