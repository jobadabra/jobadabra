// The pop-up before an update (the menu foot's Update button, or by itself once per new version: pages/update.js): what an update does, the link to what is new on the website, Update now or Later.
// Why (owner, 14 Dec 2026: "can't we show a pop-up where the user can see/click the changelog before updating?"; 15 Dec 2026: "just let the user click and be redirected on the website … Don't show any changelog in the popup").
// Built by script (index.html may only shrink). Guard: integration/app/screen-update-dialog.test.js, e2e/suites/updates.mjs.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {changelogList} from '../changelog-url.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {updateLabel} from '../update-label.js';
import {openPage} from '../updated-toast.js';
import {updateView} from '../update-view.js';
import {$} from './core.js';
import {drawProgress} from './office-progress.js';

const w = key => t(`pagesMisc.${key}`);

// The pop-up's own frame: icon, title and Close over a footer. One at a time: a newer one takes the older one's place.
function frame(words) {
  $('update-dialog')?.close();
  $('update-dialog')?.remove();
  const box = el('dialog', 'save-dialog panel-dialog'), head = el('div', 'dialog-head'), mark = el('span', 'dialog-icon'), close = el('button', 'secondary icon-btn'), title = el('h2', '', words);
  box.id = 'update-dialog'; title.id = 'update-dialog-title'; box.setAttribute('aria-labelledby', title.id);
  mark.append(icon('upload')); close.append(icon('close')); close.type = 'button'; close.title = t('pagesCommon.close'); close.setAttribute('aria-label', t('pagesCommon.close'));
  head.append(mark, title, close);
  return {box, head, title, close, foot: el('div', 'dialog-foot')};
}

/** Asks about one offered version: {version, beta, rollback}. -> true for Update now, false for Later, Esc or Close. */
export function askUpdate(update) {
  const {box, head, close, foot} = frame(updateLabel(update)), later = el('button', 'secondary', w('updateLater')), go = el('button', 'primary', w('updateNow'));
  later.id = 'update-later'; go.id = 'update-now';
  for (const button of [later, go]) button.type = 'button';
  const more = Object.assign(el('a', 'link news-more', `${t('pagesDiscoveryTours.seeNew')} →`), {id: 'update-all', href: changelogList});
  // The list now; the version's own page once the site answers 200 for it (its notes are drafted a few minutes after the release: A156).
  Promise.resolve(window.pilot.changelogLink?.(update.version)).then(url => { if (typeof url === 'string' && url.startsWith('https://')) more.href = url; }).catch(() => {});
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

/**
 * The running (or failed) update: its steps, percent, MB and time left, or why it stopped (renderer/update-view.js says the words). Closing it stops nothing.
 * `actions`: {again(), page(), report()}. -> {draw(state), open(), close()}: the same pop-up changed in place at every report; nothing is drawn once the person closed it.
 */
export function showUpdate(state, actions) {
  const {box, head, title, close, foot} = frame(''), progress = el('div', 'progress'), lead = el('p', 'dialog-lead'), note = el('p', 'dialog-lead update-note');
  progress.setAttribute('role', 'status');
  close.addEventListener('click', () => box.close());
  box.addEventListener('close', () => box.remove());
  const buttons = {
    close: [t('pagesCommon.close'), 'secondary', () => box.close()],
    report: [t('pagesReport.updateButton'), 'secondary', () => { box.close(); actions.report(); }],   // the pop-up closes first: the report opens where it stood (owner, 22 Dec 2026: "Yes, as shown (Recommended)")
    page: [t('pagesUpdateProgress.downloadPage'), 'secondary', () => actions.page()],
    restart: [t('pagesUpdateProgress.startAgain'), 'secondary', () => actions.again()],
    again: [t('pagesCommon.tryAgainShort'), 'primary', () => actions.again()],
  };
  let shown = '';
  const draw = now => {
    if (!box.isConnected) return;
    const view = updateView(now, {platform: window.pilot.platform});
    title.textContent = view.title;
    lead.textContent = view.lead; lead.hidden = !view.lead;
    note.textContent = view.note; note.hidden = !view.note;
    drawProgress(progress, view.progress, {});
    if (view.buttons.join() === shown) return;   // a button is made once: a press between two reports is never lost
    shown = view.buttons.join();
    foot.replaceChildren(...view.buttons.map(name => { const [words, kind, press] = buttons[name], button = el('button', kind, words); button.type = 'button'; button.id = `update-${name}`; button.addEventListener('click', press); return button; }));
  };
  box.append(head, lead, progress, note, foot);
  document.body.append(box);
  draw(state);
  box.showModal();
  foot.lastElementChild?.focus();
  return {draw, open: () => box.open, close: () => box.close()};
}
