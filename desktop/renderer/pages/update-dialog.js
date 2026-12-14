// The pop-up before an update (the menu foot's Update button, or by itself once per new version: pages/update.js): what an update does, the link to what is new on the website, Update now or Later.
// Why (owner, 14 Dec 2026: "can't we show a pop-up where the user can see/click the changelog before updating?"; 15 Dec 2026: "just let the user click and be redirected on the website … Don't show any changelog in the popup").
// Built by script (index.html may only shrink). Guard: integration/app/screen-update-dialog.test.js, e2e/suites/updates.mjs.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {changelogOf} from '../changelog-url.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {updateLabel} from '../update-label.js';
import {openPage} from '../updated-toast.js';
import {$} from './core.js';

const w = key => t(`pagesMisc.${key}`);

/** Asks about one offered version: {version, beta, rollback}. -> true for Update now, false for Later, Esc or Close. */
export function askUpdate(update) {
  $('update-dialog')?.remove();
  const box = el('dialog', 'save-dialog panel-dialog'), head = el('div', 'dialog-head'), mark = el('span', 'dialog-icon'), close = el('button', 'secondary icon-btn');
  const foot = el('div', 'dialog-foot'), later = el('button', 'secondary', w('updateLater')), go = el('button', 'primary', w('updateNow')), title = el('h2', '', updateLabel(update));
  box.id = 'update-dialog'; title.id = 'update-dialog-title'; box.setAttribute('aria-labelledby', title.id);
  mark.append(icon('upload')); close.append(icon('close')); close.title = t('pagesCommon.close'); close.setAttribute('aria-label', t('pagesCommon.close'));
  later.id = 'update-later'; go.id = 'update-now';
  for (const button of [close, later, go]) button.type = 'button';
  head.append(mark, title, close);
  const more = Object.assign(el('a', 'link news-more', `${t('pagesDiscoveryTours.seeNew')} →`), {id: 'update-all', href: changelogOf(update.version)});
  more.addEventListener('click', event => { event.preventDefault(); openPage(more.href); });
  foot.append(later, go);
  box.append(head, el('p', 'dialog-lead', w('updateRestarts')), more, foot);
  document.body.append(box);
  box.showModal();
  go.focus();
  return new Promise(resolve => {
    let yes = false;
    go.addEventListener('click', () => { yes = true; box.close(); });
    for (const button of [close, later]) button.addEventListener('click', () => box.close());
    box.addEventListener('close', () => { box.remove(); resolve(yes); });
  });
}
