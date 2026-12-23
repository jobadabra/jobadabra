// The "How we protect your data" popup behind the Always on card's link (owner, 5 Nov 2026). The words are renderer/always-on-protect-words.js; the dialog is #aon-protect-dialog in index.html.
// Esc and Close shut it; the native dialog gives focus back to the link that opened it.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {$, show} from './core.js';
import {MEASURES, TITLE, LEAD} from '../always-on-protect-words.js';

/** One measure as a row: its title and chip (icon + word) on one line, the plain sentence under it. */
export function measureRow({id, title, text, chip: [word, tone, glyph]}) {
  const chip = pill(word, tone); chip.prepend(icon(glyph));
  const head = el('div', 'aon-measure-head', el('b', '', title)); head.append(chip);
  const row = el('li', `aon-measure tone-${tone}`, head); row.append(el('p', 'muted', text));
  row.dataset.measure = id;
  return row;
}

const CONSENT = [['leaves', 'info'], ['kept', 'good'], ['long', 'good'], ['erase', 'good']];

// The one dialog, filled for reading (one Close button) or for the question (Cancel and Agree).
function fill({title, lead, rows, yes, no = ''}) {
  $('aon-protect-title').textContent = title;
  $('aon-protect-lead').textContent = lead;
  $('aon-protect-list').replaceChildren(...rows);
  $('aon-protect-yes').textContent = yes; $('aon-protect-yes').value = no ? 'agree' : 'default';
  $('aon-protect-no').textContent = no; show($('aon-protect-no'), !!no);
}

/** Fill the dialog's words and list (rebuilt on every open) and open it. */
export function openProtect() {
  const dialog = $('aon-protect-dialog');
  if (!dialog || dialog.open) return;
  fill({title: TITLE, lead: LEAD, rows: MEASURES.map(measureRow), yes: t('pagesCommon.close')});
  dialog.showModal();
}

/** The question before Always on "on our servers" turns on, or (`on`) for a person who has it on already, who keeps the search with a no. `copy`: "How long we keep it" also says the 7 more days. -> true only for Agree ('copy' when it said them); Cancel, Escape and the cross are no. */
export function askCloudConsent({on = false, copy = false} = {}) {
  const dialog = $('aon-protect-dialog');
  if (!dialog || dialog.open) return Promise.resolve(false);
  const row = ([id, tone]) => {
    const node = el('li', `aon-measure tone-${tone}`, el('div', 'aon-measure-head', el('b', '', t(`pagesCloudConsent.${id}`))));
    const words = t(`pagesCloudConsent.${on && id === 'erase' ? 'eraseOn' : id}Text`);
    node.append(el('p', 'muted', copy && id === 'long' ? t('pagesHeldCopy.longText', {rest: words}) : words));
    node.dataset.measure = id;
    return node;
  };
  fill({title: t(`pagesCloudConsent.${on ? 'titleOn' : 'title'}`), lead: t(`pagesCloudConsent.${on ? 'leadOn' : 'lead'}`), rows: CONSENT.map(row), yes: t(`pagesCloudConsent.${on ? 'agreeOnly' : 'agree'}`), no: t(`pagesCloudConsent.${on ? 'keepSearch' : 'cancel'}`)});
  return answered(dialog).then(yes => yes && (copy ? 'copy' : true));
}

const answered = dialog => new Promise(resolve => {
  dialog.returnValue = '';
  dialog.addEventListener('close', () => resolve(dialog.returnValue === 'agree'), {once: true});
  dialog.showModal();
});

/** The one question about 7 more days, for a person who agreed to our servers before those words (owner, 23 Dec 2026). -> true only for "Keep 7 more days"; closing it is no answer, so 24 hours. */
export function askHeldCopy() {
  const dialog = $('aon-protect-dialog'), word = key => t(`pagesHeldCopy.${key}`);
  if (!dialog || dialog.open) return Promise.resolve(false);
  fill({title: word('title'), lead: word('text'), rows: [], yes: word('keep'), no: word('day')});
  return answered(dialog);
}
