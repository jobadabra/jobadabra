// One window for every question about what our servers may keep: a title, the lines it is about, the approved words in short blocks, and two buttons. The caller owns the words and keeps the answer.
// Closing it (Escape, the cross) is no answer: null, never a no. Guard: test/unit/renderer/consent-ask.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el, tile} from './components.js';
import {icon} from './icons.js';

/** One part of a question: its icon, its name and what it says. Shared with "Moving your data" (move-data.js). */
export function askPart(glyph, name, ...words) {
  const part = el('div', 'dialog-part'), said = el('div');
  said.append(el('b', '', name), ...words);
  part.append(tile(glyph, 'neutral'), said);
  return part;
}
const listed = (lines, cls) => { const list = el('ul', cls); list.append(...lines.map(line => el('li', '', line))); return list; };

/** The window's parts for these words. `even`: both buttons weigh the same. `parts`: [{glyph, name, lines | text}], the same words told in named parts instead of `lines` and `text`. */
export function consentParts({title, text, lines = [], yes, no, even = false, parts = null}) {
  const mark = tile('shield', 'signal'), head = el('div', 'dialog-head', mark), heading = el('h2', '', title), close = el('button', 'icon-button');
  heading.id = 'consent-ask-title';
  // The window opens on its question, not on a button: no ring that looks like a choice already made, and Enter answers nothing.
  heading.setAttribute('tabindex', '-1'); heading.setAttribute('autofocus', '');
  close.value = ''; close.title = t('pagesCommon.close'); close.setAttribute('aria-label', t('pagesCommon.close')); close.append(icon('close'));
  head.append(heading, close);
  const body = el('div', 'consent-body');
  if (parts) body.append(...parts.map(part => askPart(part.glyph, part.name, part.lines ? listed(part.lines, 'dialog-part-lines') : el('p', '', part.text))));
  else {
    if (lines.length) body.append(listed(lines, 'consent-lines'));
    for (const part of [text].flat()) body.append(el('p', '', part));
  }
  const refuse = el('button', 'secondary', no), agree = el('button', even ? 'secondary' : 'primary', yes), foot = el('div', 'dialog-foot', refuse);
  refuse.value = 'no'; agree.value = 'yes'; if (yes) foot.append(agree);   // no `yes`: there is only something to read
  return [head, body, foot];
}

/** Asks. -> true (the `yes` button), false (the `no` button), or null: closed, or another window is open, so nothing was answered. */
export function askConsent(words) {
  if (document.querySelector('dialog[open]')) return Promise.resolve(null);
  const dialog = el('dialog', 'save-dialog panel-dialog consent-ask'), form = el('form');
  form.method = 'dialog'; form.append(...consentParts(words));
  dialog.setAttribute('aria-labelledby', 'consent-ask-title');
  dialog.append(form); document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => { dialog.remove(); resolve({yes: true, no: false}[dialog.returnValue] ?? null); }, {once: true});
    dialog.showModal();
  });
}
