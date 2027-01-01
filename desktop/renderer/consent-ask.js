// One window for every question about what our servers may keep: a title, the lines it is about, the approved words in short blocks, and two buttons. The caller owns the words and keeps the answer.
// Closing it (Escape, the cross) is no answer: null, never a no. Guard: test/unit/renderer/consent-ask.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {icon} from './icons.js';

/** The window's parts for these words. `even`: both buttons weigh the same. */
export function consentParts({title, text, lines = [], yes, no, even = false}) {
  const mark = el('span', 'dialog-icon'), head = el('div', 'dialog-head', mark), heading = el('h2', '', title), close = el('button', 'icon-button');
  heading.id = 'consent-ask-title'; mark.append(icon('shield'));
  close.value = ''; close.title = t('pagesCommon.close'); close.setAttribute('aria-label', t('pagesCommon.close')); close.append(icon('close'));
  head.append(heading, close);
  const body = el('div', 'consent-body');
  if (lines.length) { const list = el('ul', 'consent-lines'); list.append(...lines.map(line => el('li', '', line))); body.append(list); }
  for (const part of [text].flat()) body.append(el('p', '', part));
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
