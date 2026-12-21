// The rows of Needs you and Ready to send, drawn. Needs you: its three sections, the easiest first, and one orange button per row that does the row's next step (renderer/next-step.js decides both).
// Why (owner, 20 Dec 2026, on the renders: "B, every button orange"; via coordinator 27: "guide him with call to action button on what is next step"): these sections replace "Submission needs
// verification" and "Needs you first", so a job is in one place only. Rows come from session-log.js (applications) and ready-tab.js (checked jobs, not started); nothing here submits.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, moreButton, pill} from '../components.js';
import {actionButton} from './action-row.js';
import {WORKING, buttonOf, lineOf, needSections} from '../next-step.js';
import {readyPress} from '../ready-action.js';
import {reopening} from '../reopening.js';
import {openNeedsDetails} from './needs-details.js';

const word = (key, values) => t(`pagesNextStep.${key}`, values);
const focusTitle = (box, key) => {
  const row = [...box.querySelectorAll('.ss-row')].find(node => node.dataset.key === key);
  row?.querySelector('.ss-row-title')?.focus({preventScroll: true});
};
/** A section's head: the first says the gain ("4 jobs need just one step from you"), the others their name and count. */
function headOf(name, count) {
  const head = el('div', 'ready-group-head');
  head.append(el('h2', '', name === 'one' ? word('oneTitle', {count}) : word(`${name}Title`)));
  if (name !== 'one') head.append(pill(String(count), 'warn'));
  if (name === 'answer') head.append(el('span', 'muted', word('answerLead')));
  return head;
}
/** A row's ⋯ (owner, 21 Dec 2026: "let's add this action menu in the main list."): its menu opens without opening the row; off while the application is being ended. */
export function rowMore(items, title, ending = false) {
  const more = moreButton(items, t('pagesCommon.more'));
  more.classList.add('ss-row-more');
  more.setAttribute('aria-label', `${t('pagesCommon.more')}: ${title}`);
  more.disabled = ending;
  more.addEventListener('click', event => event.stopPropagation());
  return more;
}
/**
 * One row. `menu()` gives its ⋯. While `ending`, the step button says "Cancelling…" and cannot run. `open` handles the row itself, and `details` makes its title a read-only summary.
 * The button shows it is busy while its press runs, also across the list's redraws (ready-action.js), and a press that throws calls `failed(reason)` (the window's toast, passed in: importing it here would load the whole window). A step the app does itself has no button.
 */
export function rowOf({key, step, fit, title, company, tell = '', logo, press, menu = null, ending = false, open = null, line = '', current = false, details = null}, failed) {
  const mine = !ending && !WORKING.has(step[0]), li = el('li', `ss-row tone-${mine ? 'warn' : 'info'}${current ? ' is-current' : ''}${open ? '' : ' is-job'}`), words = el('div', 'ss-row-words'), role = el('b', 'ss-row-role', title);
  Object.assign(li.dataset, {stage: 'needs', step: step[0], key});
  role.title = title;   // one line in the list; the whole title on hover
  if (details) {
    const trigger = actionButton(title, 'secondary', event => {
      // Why (21 Dec 2026, owner): inspecting saved details must stay in this read-only panel.
      event.stopPropagation();
      const box = li.closest('#ap-needs-sections');
      openNeedsDetails({title, company, ...details}, () => focusTitle(box, key));
    });
    trigger.classList.add('ss-row-title');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'dialog');
    role.replaceChildren(trigger);
  }
  const opens = reopening(key);   // pressed here or in its drawer: the row stays where it is and says so until the app answers
  const said = opens ? (step[0] === 'FillAgain' ? t('pagesCommon.starting') : word('lineReopening')) : line || lineOf(step), next = el('span', `small ss-row-next ${mine ? 'is-needs' : 'is-filling'}`, said);
  next.title = said;
  words.append(role, el('span', 'muted small ss-row-top', [company, tell, Number.isFinite(fit) ? t('pagesReadyTab.match', {fit}) : ''].filter(Boolean).join(' · ')), next);
  const label = ending ? t('pagesSessionStates.cancelling') : buttonOf(step);
  let button = null;
  if (label) {
    const action = readyPress(`step:${key}:${step[0]}`, async () => { await press(step, button); }, failed, t('pagesCommon.tryAgain'));
    button = actionButton(label, ending ? 'secondary' : 'primary', event => { event.stopPropagation(); return action.run(); });
    button.classList.add('small-btn', 'ss-row-do');
    button.setAttribute('aria-label', [`${label}: ${title}`, step[1]?.question].filter(Boolean).join(', '));
    action.made(button);
    if (opens || ending) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  }
  li.append(...[logo, words, button, menu && rowMore(menu, title, ending)].filter(Boolean));
  if (open) li.addEventListener('click', open);
  return li;
}
/** Draws the sections of `entries` into `box`; no entry leaves it empty. */
export function paintNeeds(box, entries, failed) {
  const active = document.activeElement;
  const focusedKey = active?.matches('.ss-row-title') && box.contains(active) && active.closest('.ss-row').dataset.key;
  box.replaceChildren(...needSections(entries).map(({name, rows}) => {
    const card = el('section', 'card ready-group ap-now'), list = el('ol', 'ss-list');
    card.dataset.section = name;
    list.append(...rows.map(entry => rowOf(entry, failed)));
    card.append(headOf(name, rows.length), list);
    return card;
  }));
  if (focusedKey) focusTitle(box, focusedKey);
}
