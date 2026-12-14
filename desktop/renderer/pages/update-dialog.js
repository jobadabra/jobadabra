// The pop-up before an update (the menu foot's Update button, pages/update.js): what changes in the version, the link to its changelog page, Update now or Later.
// It opens at once and Update now works at once: the headlines (lib/update-notes.js) come in when they are read; without them the link stands alone.
// Why (owner, 14 Dec 2026: "can't we show a pop-up where the user can see/click the changelog before updating?"). A pop-up and not a toast: it asks for a decision.
// Built by script (index.html may only shrink). Guard: integration/app/screen-update-dialog.test.js, test/unit/main/update-notes.test.js, e2e/suites/updates.mjs.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {changelogOf} from '../changelog-url.js';
import {updateLabel} from '../update-label.js';
import {openPage} from '../updated-toast.js';
import {$} from './core.js';

const w = key => t(`pagesMisc.${key}`);
/** The headlines as rows, or nothing to draw: null. */
export function notesList(items) {
  if (!items?.length) return null;
  const list = el('ul', 'update-notes');
  for (const {lead, text} of items) { const row = el('li', ''); row.append(el('b', '', lead), el('p', 'muted', text)); list.append(row); }
  return list;
}

/** Asks about one offered version: {version, beta, rollback}. -> true for Update now, false for Later, Esc or Close. */
export function askUpdate(update) {
  $('update-dialog')?.remove();
  const box = el('dialog', 'save-dialog panel-dialog'), head = el('div', 'dialog-head'), mark = el('span', 'dialog-icon'), close = el('button', 'secondary icon-btn');
  const what = el('div', ''), foot = el('div', 'dialog-foot'), later = el('button', 'secondary', w('updateLater')), go = el('button', 'primary', w('updateNow')), title = el('h2', '', updateLabel(update));
  box.id = 'update-dialog'; title.id = 'update-dialog-title'; box.setAttribute('aria-labelledby', title.id);
  mark.append(icon('upload')); close.append(icon('close')); close.title = t('pagesCommon.close'); close.setAttribute('aria-label', t('pagesCommon.close'));
  later.id = 'update-later'; go.id = 'update-now';
  for (const button of [close, later, go]) button.type = 'button';
  head.append(mark, title, close);
  const more = Object.assign(el('a', 'link news-more', `${w('updateSeeAll')} →`), {id: 'update-all', href: changelogOf(update.version)});
  what.setAttribute('aria-live', 'polite');
  what.append(el('p', 'muted small', w('updateReading')));
  foot.append(later, go);
  box.append(head, el('p', 'dialog-lead', w('updateRestarts')), what, more, foot);
  document.body.append(box);
  void window.pilot.updateNotes().catch(() => []).then(items => what.replaceChildren(...[notesList(items)].filter(Boolean)));
  more.addEventListener('click', event => { event.preventDefault(); openPage(more.href); });
  box.showModal();
  go.focus();
  return new Promise(resolve => {
    let yes = false;
    go.addEventListener('click', () => { yes = true; box.close(); });
    for (const button of [close, later]) button.addEventListener('click', () => box.close());
    box.addEventListener('close', () => { box.remove(); resolve(yes); });
  });
}
