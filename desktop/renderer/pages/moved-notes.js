// Profile → Your details: the notes a move from Notion kept ("Notes from Notion" in the Profile), for their owner to read and delete; no AI reads them.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {confirmPopup} from '../own-popup.js';
import {settingDone} from '../setting-save.js';
import {withoutMoveNotes} from '../notes-aside.js';
import {$} from './core.js';
import {showOnTab} from './tab-part.js';

const word = key => t(`pagesMovedNotes.${key}`);
const target = {view: 'settings', section: 'profile'};
const lineOf = entry => (entry.type === 'table' ? entry.rows.map(row => row.cells.join(' | ')) : [entry.text]).filter(Boolean);

/** Draws the card (folded by the page, profile-fold.js); hidden when the Profile holds no moved notes. */
export async function showMovedNotes() {
  const card = $('setting-moved-notes');
  if (!card) return;
  const page = await window.pilot.textOutline('profile', {whole: true}).catch(() => null);
  const all = page?.items || [], own = new Set(withoutMoveNotes(all));
  const notes = all.filter(entry => !own.has(entry) && !(entry.type === 'heading_2' && entry.text.trim() === 'Notes from Notion'));   // words-ok: the heading a move stored // about Notion
  showOnTab(card, notes.length > 0);
  if (!notes.length) return;
  const body = $('moved-notes-body');
  body.replaceChildren(...notes.flatMap(entry => (/^heading_/.test(entry.type) ? [el('h4', '', entry.text)] : lineOf(entry).map(line => el('p', 'muted', line)))));
  const remove = Object.assign(el('button', 'danger-outline small-btn', word('delete')), {type: 'button'});
  body.append(remove);
  card.querySelector('h3').textContent = word('title');
  card.querySelector('.card-words p').textContent = word('lead');
  remove.addEventListener('click', async () => {
    if (!await confirmPopup(word('question'), word('confirm'), {danger: true, popup: 'delete-moved-notes'})) return;
    const result = await window.pilot.deleteMoveNotes().catch(error => ({ok: false, error: error.message}));
    settingDone(result.ok ? {ok: true} : {ok: false, error: `${word('failed')} ${result.error || ''}`.trim()}, target);
    showMovedNotes();
  });
}
