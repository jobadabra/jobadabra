// The questions a closed form still asked the person, each with an answer box: a saved answer is kept with their answers, so Fill it again (or a restore) puts it in.
// Why (coordinator 27, 18 Dec 2026, owner's screenshot of one Doctolib card): the row said "Your turn: answer 1 question", yet the closed card showed no question and no way to answer it.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {answerControl} from '../question-control.js';
import {formatFor} from '../question-kind.js';
import {plainError} from '../run-warnings.js';
import {closedQuestions} from '../live-card.js';

/**
 * The block under a closed card: its lead and one row per question (label, answer control, Save). `remember(question, answer)`: window.pilot.rememberAnswer ({ok, error});
 * `typed`: {question: text} already typed in an earlier block of the same form, kept in the new one. `toast(title, text, place, tone)`: the window's toast (pages/startup.js toastMessage, passed in: importing it here closes an import cycle). Each result is a toast (owner rule). -> the block, or null with no question left.
 */
export function closedQuestionsBlock(state, {toast, remember = (question, answer) => window.pilot.rememberAnswer(question, answer), place = null, together = false, closed = false, use = null, typed: kept = {}} = {}) {
  const questions = closedQuestions(state);
  if (!questions.length) return null;
  const list = el('ol', 'live-closed-asks'), typed = [];
  let used = false, writing = 0;
  for (const question of questions) {
    let answer = String(kept[question] || '');   // what the person typed in this question's box before the block was drawn again
    // The page's own kind of value is not kept with a closed form's labels, so it is a text answer; formatFor draws the typed control once a kind is known.
    const input = answerControl(formatFor({}), answer, next => { answer = next; }, {ariaLabel: question, placeholder: t('pagesCommon.yourAnswer')});
    input.classList.add('ss-ask-input');
    const save = actionButton(t('pagesCommon.save'), 'secondary', async () => {
      const value = String(answer || input.value || '').trim();
      if (!value) { input.focus(); return; }
      save.disabled = true;
      const result = await Promise.resolve(remember(question, value)).catch(error => ({ok: false, error: String(error?.message || error)}));
      save.disabled = false;
      if (result?.ok) toast?.(t('pagesReadyTab.answerSaved'), t('pagesReadyTab.answerSavedText'), place, 'good');
      else toast?.(t('pagesReadyTab.answerNotSaved'), plainError(result?.error || ''), place, 'bad');
    });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') save.click(); });
    const line = el('div', 'ss-ask-line');
    const row = el('li', 'live-closed-ask');
    // Why (A01, the 0.9.71 retest, via coordinator 27; owner: "Build it, show me first"): on a held page each question has its own "Use for this job", which writes that one field
    // into the page (`use(question, value)` -> 'done' | 'gone' | 'refused', pages/held-answer-press.js); Continue filling stays for several at once.
    const one = together && use && actionButton(t('pagesReadyTab.useOne'), 'secondary', async () => {
      const value = String(answer || input.value || '').trim();
      if (!value) { input.focus(); return; }
      one.disabled = true;
      writing += 1;
      const result = await Promise.resolve(use(question, value)).catch(() => 'refused');
      writing -= 1;
      if (result !== 'done') { one.disabled = false; return; }
      used = true;
      input.disabled = true;
      row.classList.add('is-used');
      line.append(el('span', 'muted small ss-ask-used', t('pagesReadyTab.usedOne')));
    });
    line.append(input, ...(together ? [one].filter(Boolean) : [save]));
    typed.push({question, value: () => String(answer || input.value || '').trim(), input});
    row.append(el('b', 'small', question), line);
    list.append(row);
  }
  const block = el('div', 'live-closed-questions');
  // Why (owner, 18 Dec 2026, AskUserQuestion "Build Continue filling"; mockup board 4): together, the questions are one card with one way on, Continue filling (session-live.js), not a Save each.
  if (together) block.append(el('h3', 'live-asks-title', t('pagesReadyTab.asksTitle')), el('p', 'small muted', t('pagesReadyTab.asksLead')), list, el('p', 'small muted', t(closed ? 'pagesReadyTab.asksFallbackClosed' : 'pagesReadyTab.asksFallback')));
  else block.append(el('p', 'small', t('pagesReadyTab.closedAsk')), list);
  block.answers = () => typed.map(row => ({question: row.question, value: row.value(), input: row.input}));
  block.used = () => used || writing > 0;   // a field was written into the page from here, or is being written: the drawer keeps the block while the run goes on
  return block;
}
