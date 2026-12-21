// Answer a reusable factual question without starting an application: the question the answers queue cannot hold, with a box to save it here.
// Why (21 Dec 2026, owner audit): Answer must never open or fill a new employer page.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {choiceOf} from '../answer-here-choice.js';
import {answerControl} from '../question-control.js';
import {formatFor} from '../question-kind.js';

/** Asks about one question of `job` ({company, title}: one grey line under the question, owner 18 Dec 2026). -> a promise of choiceOf's answer. */
export function askAnswerHere(question, job = {}) {
  $('answer-here-dialog')?.remove();
  const box = el('dialog', 'save-dialog panel-dialog'), head = el('div', 'dialog-head'), close = el('button', 'secondary icon-btn'), title = el('h2', '', question);
  // The typed answer control (renderer/question-control.js), as a closed form's questions draw it: the readiness check keeps no kind for the question, so it is a text answer until one is known.
  let typed = '';
  const input = answerControl(formatFor({}), '', next => { typed = next; }, {ariaLabel: question, placeholder: t('pagesCommon.yourAnswer')}), foot = el('div', 'dialog-foot');
  input.classList.add('ss-ask-input');
  const save = el('button', 'primary', t('pagesReadinessTab.saveAnswer'));
  box.id = 'answer-here-dialog'; title.id = 'answer-here-title'; box.setAttribute('aria-labelledby', title.id);
  close.append(icon('close')); close.title = t('pagesCommon.close'); close.setAttribute('aria-label', t('pagesCommon.close'));
  for (const button of [close, save]) button.type = 'button';
  head.append(title, close);
  foot.append(save);
  const which = [job.company, job.title].filter(Boolean).join(' · ');
  box.append(head, ...(which ? [el('p', 'small muted', which)] : []), input, foot);
  document.body.append(box);
  box.showModal();
  input.focus();
  return new Promise(resolve => {
    let how = '';
    const answer = () => typed || input.value || '';
    save.addEventListener('click', () => { if (!answer().trim()) { input.focus(); return; } how = 'save'; box.close(); });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') save.click(); });
    close.addEventListener('click', () => box.close());
    box.addEventListener('close', () => { box.remove(); resolve(choiceOf(how, answer())); });
  });
}
