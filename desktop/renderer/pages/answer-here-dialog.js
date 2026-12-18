// The pop-up before Answer opens a Chrome application: the question the answers queue cannot hold, a box to answer it here, or "Open and fill in Chrome" (named before the press).
// Why (owner's 0.9.71 retest, 18 Dec 2026, A05): on 9fin, Answer started a Chrome application and its autofill, and only a toast afterwards said why. A pop-up asks, a toast informs
// (owner, 13 Dec 2026): one question, two choices, no extra paragraph. Used by pages/jobs-readiness-queue.js; guard test/unit/renderer/answer-here-choice.test.js.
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
  const chrome = el('button', 'secondary', t('pagesReadinessTab.openFillChrome')), save = el('button', 'primary', t('pagesReadinessTab.saveAnswer'));
  box.id = 'answer-here-dialog'; title.id = 'answer-here-title'; box.setAttribute('aria-labelledby', title.id);
  close.append(icon('close')); close.title = t('pagesCommon.close'); close.setAttribute('aria-label', t('pagesCommon.close'));
  for (const button of [close, chrome, save]) button.type = 'button';
  head.append(title, close);
  foot.append(chrome, save);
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
    chrome.addEventListener('click', () => { how = 'chrome'; box.close(); });
    close.addEventListener('click', () => box.close());
    box.addEventListener('close', () => { box.remove(); resolve(choiceOf(how, answer())); });
  });
}
