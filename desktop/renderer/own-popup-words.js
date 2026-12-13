// The words of our own pop-ups and toasts, without a page (owner, 13 Dec 2026): a question cut into title and text (renderer/own-popup.js), and the line of a toast the app raised that names where its click leads
// (renderer/pages/startup.js). Guard: test/unit/renderer/own-popup.test.js.
import {t} from '../i18n/own-popup.js';

/** "Delete “x”? It is gone for good." -> the question as the title, the rest as the text. */
export function wordsOf(question) {
  const said = String(question).trim(), line = said.indexOf('\n');   // a blank line parts them where the words have one (a job's title may hold a "?")
  const first = line > 0 && said[line - 1] === '?' ? line : (/\?(?=\s)/.exec(said)?.index ?? said.length - 1) + 1;
  return {title: said.slice(0, first), text: said.slice(first).trim()};
}

/** "See the result", "Open the job"…: the words for a target (renderer/targets.js). */
export const leadsTo = place => t(`ownPopup.${place.run !== undefined ? 'seeResult' : place.job ? 'openJob' : place.session ? 'openApplication' : 'open'}`);
