// The quiet line under an answer given in the drawer: what was saved for the next applications, in the general words it was saved in, with Change; or that it stays with this application.
// Owner, 23 Dec 2026, on the picture: "Yes, build it (Recommended)"; it replaces the drawer's "Answer saved" toast. Guard: test/unit/renderer/saved-line.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {plainError} from '../run-warnings.js';
import {answerControl} from '../question-control.js';
import {formatFor} from '../question-kind.js';
import {actionButton} from './action-row.js';

// The saved record's key for its one save (lib/details-review.js `taught`): only while it still holds what this line shows.
const keyOf = ({question, answer}) => `details:taught:${JSON.stringify({page: 'answers', label: question, value: answer})}`;

/** `saved`: {record: {question, answer, home?}} saved for next time (home: its place in Your details, changed there) or {here: true}. -> the line, or null when nothing is known yet. */
export function savedLine(saved) {
  if (!saved?.record && !saved?.here) return null;
  const line = el('div', 'small muted ss-ask-saved');
  const draw = () => {
    if (!saved.record) { line.replaceChildren(el('span', '', t('pagesReadyTab.keptHere'))); return; }
    const {question, answer, home} = saved.record, change = Object.assign(el('a', 'link', t('pagesReadyTab.changeSaved')), {href: '#'});
    change.addEventListener('click', event => { event.preventDefault(); edit(); });
    line.replaceChildren(el('span', '', t('pagesReadyTab.savedNext', {what: `${question.replace(/[\s:]+$/, '')} · ${answer}`})), ...(home ? [] : [change]));
  };
  const edit = () => {
    let typed = saved.record.answer;
    const format = /^(yes|no)$/i.test(typed) ? formatFor({marked: {kind: 'yes_no'}}) : {control: 'line'}, said = el('span', 'ss-ask-missed');   // a saved Yes or No is changed with its two buttons
    const input = answerControl(format, typed, next => { typed = next; }, {ariaLabel: saved.record.question});
    const save = actionButton(t('pagesCommon.save'), 'secondary', async () => {
      const value = typed.trim();
      if (!value || value === saved.record.answer) { draw(); return; }
      save.disabled = true;
      const result = await Promise.resolve(window.pilot.answerQuestion(keyOf(saved.record), value, null, {})).catch(error => ({ok: false, error: String(error?.message || error)}));
      if (result?.ok) { saved.record = {...saved.record, answer: value}; draw(); return; }
      save.disabled = false;
      said.textContent = result?.error ? plainError(result.error) : t('pagesCommon.tryAgain');   // what was typed stays
    });
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && event.target?.tagName !== 'BUTTON') save.click(); if (event.key === 'Escape') { event.stopPropagation(); draw(); } });
    line.replaceChildren(el('span', '', saved.record.question), input, save, said);
    (input.querySelector('button') || input).focus();
  };
  draw();
  return line;
}
