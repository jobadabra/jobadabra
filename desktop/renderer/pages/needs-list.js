// Needs you, drawn: its three sections, the easiest first, and one orange button per row that does the row's next step (renderer/next-step.js decides both).
// Why (owner, 20 Dec 2026, on the renders: "B, every button orange"; via coordinator 27: "guide him with call to action button on what is next step"): these sections replace "Submission needs
// verification" and "Needs you first", so a job is in one place only. Rows come from session-log.js (applications) and ready-tab.js (checked jobs, not started); nothing here submits.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {actionButton} from './action-row.js';
import {buttonOf, lineOf, needSections} from '../next-step.js';

const word = (key, values) => t(`pagesNextStep.${key}`, values);
/** A section's head: the first says the gain ("4 jobs need just one step from you"), the others their name and count. */
function headOf(name, count) {
  const head = el('div', 'ready-group-head');
  head.append(el('h2', '', name === 'one' ? word('oneTitle', {count}) : word(`${name}Title`)));
  if (name !== 'one') head.append(pill(String(count), 'warn'));
  if (name === 'answer') head.append(el('span', 'muted', word('answerLead')));
  return head;
}
/**
 * One row. `entry`: {key, step, fit, title, company, tell, logo, press(step), open?, line?, current?}; `open` is the press on the row itself (none for a job that has no application yet).
 * The button is off while its press runs, and on again after: a press that changes nothing (a dialog cancelled) draws nothing new.
 */
function rowOf({key, step, fit, title, company, tell = '', logo, press, open = null, line = '', current = false}) {
  const li = el('li', `ss-row tone-warn${current ? ' is-current' : ''}${open ? '' : ' is-job'}`), words = el('div', 'ss-row-words'), role = el('b', 'ss-row-role', title);
  Object.assign(li.dataset, {stage: 'needs', step: step[0], key});
  role.title = title;   // one line in the list; the whole title on hover
  const said = line || lineOf(step), next = el('span', 'small ss-row-next is-needs', said);
  next.title = said;
  words.append(role, el('span', 'muted small ss-row-top', [company, tell, Number.isFinite(fit) ? t('pagesReadyTab.match', {fit}) : ''].filter(Boolean).join(' · ')), next);
  const label = buttonOf(step), button = actionButton(label, 'primary', async event => {
    event.stopPropagation();
    button.disabled = true;
    try { await press(step, button); } finally { button.disabled = false; }
  });
  button.classList.add('small-btn', 'ss-row-do');
  button.setAttribute('aria-label', [`${label}: ${title}`, step[1]?.question].filter(Boolean).join(', '));
  li.append(...[logo, words, button].filter(Boolean));
  if (open) li.addEventListener('click', open);
  return li;
}
/** Draws the sections of `entries` into `box`; no entry leaves it empty. */
export function paintNeeds(box, entries) {
  box.replaceChildren(...needSections(entries).map(({name, rows}) => {
    const card = el('section', 'card ready-group ap-now'), list = el('ol', 'ss-list');
    card.dataset.section = name;
    list.append(...rows.map(rowOf));
    card.append(headOf(name, rows.length), list);
    return card;
  }));
}
