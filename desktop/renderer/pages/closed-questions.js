// The questions a closed form still asked the person, each with an answer box: a saved answer is kept with their answers, so Fill it again (or a restore) puts it in.
// Why (coordinator 27, 18 Dec 2026, owner's screenshot of one Doctolib card): the row said "Your turn: answer 1 question", yet the closed card showed no question and no way to answer it.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {toastMessage} from './startup.js';
import {plainError} from '../run-warnings.js';
import {closedQuestions} from '../live-card.js';

/**
 * The block under a closed card: its lead and one row per question (label, answer box, Save). `remember(question, answer)`: window.pilot.rememberAnswer ({ok, error}).
 * Each result is a toast (owner rule: toasts, not in-line messages). -> the block, or null with no question left.
 */
export function closedQuestionsBlock(state, {remember = (question, answer) => window.pilot.rememberAnswer(question, answer), place = null} = {}) {
  const questions = closedQuestions(state);
  if (!questions.length) return null;
  const list = el('ol', 'live-closed-asks');
  for (const question of questions) {
    const input = Object.assign(el('input', 'ss-ask-input'), {type: 'text', placeholder: t('pagesCommon.yourAnswer')});
    input.setAttribute('aria-label', question);
    const save = actionButton(t('pagesCommon.save'), 'secondary', async () => {
      const value = input.value.trim();
      if (!value) { input.focus(); return; }
      save.disabled = true;
      const result = await Promise.resolve(remember(question, value)).catch(error => ({ok: false, error: String(error?.message || error)}));
      save.disabled = false;
      if (result?.ok) toastMessage(t('pagesReadyTab.answerSaved'), t('pagesReadyTab.answerSavedText'), place, 'good');
      else toastMessage(t('pagesReadyTab.answerNotSaved'), plainError(result?.error || ''), place, 'bad');
    });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') save.click(); });
    const line = el('div', 'ss-ask-line');
    line.append(input, save);
    const row = el('li', 'live-closed-ask');
    row.append(el('b', 'small', question), line);
    list.append(row);
  }
  const block = el('div', 'live-closed-questions');
  block.append(el('p', 'small', t('pagesReadyTab.closedAsk')), list);
  return block;
}
