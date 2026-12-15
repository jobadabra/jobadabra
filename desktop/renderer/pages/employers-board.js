// Settings → Employers & job boards → Add a job board (also ⌘K, and "Search this whole board" in Add a job): the person pastes a board, a search on it or a company's
// jobs page; the engine reads it once at once and says in plain words what it found or why it can't, and only then is it added (lib/job-boards-handlers.js).
// Built by script (index.html may only shrink). Guarded by test/unit/renderer/employers-board.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {boardWords} from '../employers-view.js';
import {icon} from '../icons.js';
import {settingSaved} from '../setting-save.js';
import {NO_PLACE} from '../targets.js';
import {$} from './core.js';

export const BOARD_ID = 'emp-board';
const ASKABLE = new Set(['refuses', 'unreadable', 'no_jobs', 'search_lost']);   // lib/job-boards-handlers.js ASK_WHY: what the site takes
const w = (key, values) => t(`pagesEmployers.${key}`, values);

let after = () => {};
function dialog() {
  const box = el('dialog', 'save-dialog panel-dialog'), form = el('form', ''), head = el('div', 'dialog-head'), mark = el('span', 'dialog-icon');
  const close = el('button', 'secondary icon-btn'), label = el('label', '', w('boardAddress')), field = el('input', ''), answer = el('div', '');
  const cancel = el('button', 'secondary', t('pagesCommon.cancel')), go = el('button', 'primary', w('boardCheck')), foot = el('div', 'dialog-foot');
  box.id = 'emp-board-dialog'; mark.append(icon('globe')); close.append(icon('close'));
  close.type = cancel.type = 'button'; go.type = 'submit'; go.id = 'emp-board-go';
  close.setAttribute('aria-label', t('pagesCommon.close')); close.title = t('pagesCommon.close');
  head.append(mark, el('h2', '', w('boardTitle')), close);
  label.htmlFor = 'emp-board-url'; Object.assign(field, {id: 'emp-board-url', type: 'url', required: true, placeholder: 'https://…'});
  answer.setAttribute('aria-live', 'polite');
  foot.append(cancel, go);
  form.append(head, el('p', 'dialog-lead', w('boardLead')), label, field, el('p', 'muted small field-hint', w('boardHint')), answer, foot);
  box.append(form);
  let found = null, asked = 0;
  const say = words => {
    if (!words) { answer.replaceChildren(); return; }
    const alert = el('div', `alert tone-${words.tone}`), text = el('div', '');
    text.append(el('b', '', words.title), el('p', '', words.text));
    if (found?.partly || ASKABLE.has(found?.reason)) text.append(askLine());
    alert.append(icon(words.tone === 'good' ? 'check' : 'alert'), text);
    answer.replaceChildren(alert);
  };
  const askLine = () => {
    const ask = Object.assign(el('button', 'secondary small-button', w('boardAsk')), {type: 'button', id: 'emp-board-ask'}), line = el('div', 'board-ask');
    ask.addEventListener('click', async () => {
      ask.disabled = true;
      const sent = await window.pilot.boardAsk(field.value.trim(), found.partly ? 'search_lost' : found.reason).catch(() => null);
      if (sent?.ok) { line.replaceChildren(el('p', 'muted', w('boardAsked'))); return; }
      ask.disabled = false; line.lastChild.textContent = w('boardAskFailed');
    });
    line.append(ask, el('p', 'muted small', w('boardAskSends')));
    return line;
  };
  const fresh = () => { asked += 1; found = null; go.disabled = false; go.textContent = w('boardCheck'); say(null); };
  field.addEventListener('input', fresh);   // another address: the old answer is not its answer
  for (const button of [close, cancel]) button.addEventListener('click', () => box.close());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const url = field.value.trim(), mine = ++asked;
    go.disabled = true;
    if (found?.ok) {
      const added = await window.pilot.boardAdd(url).catch(() => null);
      if (mine !== asked) return;
      if (!added?.ok) { found = null; go.disabled = false; go.textContent = w('boardCheck'); say(boardWords(added)); return; }
      box.close();
      settingSaved({body: t('pagesEmployers.boardAdded', {name: added.name}), target: NO_PLACE.itself});   // said here, wherever it was opened (Settings, the Find jobs menu)
      after(added);
      return;
    }
    answer.replaceChildren(el('p', 'muted small', w('boardChecking')));
    const read = await window.pilot.boardCheck(url).catch(() => null);
    if (mine !== asked) return;
    found = read; go.disabled = false; say(boardWords(read));
    if (read?.ok) go.textContent = w(read.partly ? 'boardAddAnyway' : read.kind === 'employer' ? 'boardAddEmployer' : 'boardAddThis');
  });
  box.fresh = (url = '') => { field.value = url; fresh(); };
  return box;
}

/** Opens the dialog, with an address when one was pasted elsewhere. `added(found)`: what happens once the board is in the list. */
export function openBoard(url = '', added = null) {
  const box = $('emp-board-dialog') || document.body.appendChild(dialog());
  if (added) after = added;
  box.fresh(url);
  if (!box.open) box.showModal();
  $('emp-board-url').focus();
}

/** The page's button, before "Add from a page"; `added(found)` refreshes the table. */
export function addBoardButton(added) {
  if ($(BOARD_ID)) return;
  after = added;
  const button = el('button', 'secondary with-icon');
  button.id = BOARD_ID; button.type = 'button';
  button.append(icon('plus'), el('span', '', w('boardAdd')));
  button.addEventListener('click', () => openBoard());
  $('emp-paste').before(button);
}

/** The answers to the boards this person asked for, each said once as a notice (lib/job-boards-handlers.js news). */
export async function sayBoardNews(toast) {
  const place = {card: BOARD_ID};
  for (const one of (await window.pilot.boardNews().catch(() => null)) || []) {
    if (one.state === 'declined') toast({title: w('boardNoTitle', {name: one.name}), body: w('boardNoText'), tone: 'info', notice: true, target: place});
    else toast({title: w('boardNowTitle', {name: one.name}), body: w(one.state === 'added' ? 'boardNowAdded' : 'boardNowReadable'), tone: 'good', notice: true, target: place});
  }
}

/** In Add a job: the way to the whole board, with the address already typed. */
export function offerWholeBoard() {
  const line = el('p', 'muted small board-offer', `${w('boardWhole')} `), button = el('button', 'secondary small-button', w('boardWholeGo'));
  button.type = 'button'; button.id = 'import-board';
  button.addEventListener('click', () => { const url = $('import-url').value.trim(); $('import-dialog').close(); openBoard(url); });
  line.append(button);
  $('import-message').before(line);
}
