// Profile → About you, the card "N answers would help most": up to three questions with nothing saved, the first of the drawers' own ranked lists (a question that stopped a fill, then the
// most asked: renderer/question-filter.js), answered right here through the drawer's one save (answerQuestion), so an answer has one home however it is given.
// Why (owner, 23 Dec 2026): "ask the user only when we need his input"; a choice saves on its press, typed words on Save. A suggested or doubtful answer is a line of the list, not a question here.
// Invariants: a press saves this one answer and nothing else; a failed save keeps the words and says why; the card is hidden when nothing is asked.
// Guarded by test/unit/renderer/helpful-answers.test.js.
import '../../i18n/screens-pages.js';
import '../../i18n/screens.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {answerControl} from '../question-control.js';
import {markFor} from '../question-kind.js';
import {alsoKeys} from '../question-wordings.js';
import {settingDone} from '../setting-save.js';
import {MOST, askable} from '../known-rows.js';
import {loadQuestions, openDrawerAt, questionsNow} from './jobs-questions.js';
import {showOnTab} from './tab-part.js';

const $ = id => document.getElementById(id);
const TARGET = {target: {view: 'settings', section: 'profile'}};
const typed = new Map();   // question key → words not saved yet: a redraw keeps them
const BUTTONS = {most: 5, chars: 36};   // a choice this short is a row of buttons, one press; a longer one keeps its menu
const asButtons = format => format?.control === 'single' && !format.list && format.options?.length <= BUTTONS.most && format.options.join('').length <= BUTTONS.chars;
function choice(options, label, onPick) {
  const box = el('div', 'segmented');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  box.append(...options.map(option => { const button = Object.assign(el('button', '', option), {type: 'button'}); button.addEventListener('click', () => onPick(option)); return button; }));
  return box;
}

async function save(q, value, row) {
  row.querySelectorAll('button, input, textarea, select').forEach(node => { node.disabled = true; });
  const result = await window.pilot.answerQuestion(q.answerKey || q.key, value, markFor(q.format), ...(!q.answerKey && q.also?.length ? [{also: alsoKeys(q)}] : [])).catch(error => ({ok: false, error: error.message}));
  settingDone(result, TARGET);
  if (result?.ok) {
    typed.delete(q.key);
    document.dispatchEvent(new Event('question-answered'));   // the list reads its lines again (details-facts.js, application-answers.js)
    await loadQuestions({force: true}).catch(() => {});
  }
  drawHelpful();
}

function askRow(q) {
  const row = el('div', 'known-ask'), words = el('div'), side = el('div', 'known-ask-side'), press = Object.assign(el('button', 'secondary small-btn', t('pagesCommon.save')), {type: 'button'});
  words.append(el('b', '', q.question), el('span', 'muted small', q.company ? t('screenAboutYou.askedBy', {company: q.company}) : q.hint || ''));
  if (asButtons(q.format)) { side.append(choice(q.format.options, q.question, value => save(q, value, row))); row.append(words, side); return row; }
  let value = typed.get(q.key) || '';
  const control = answerControl(q.format, value, next => {
    value = String(next).trim();
    if (value) typed.set(q.key, value); else typed.delete(q.key);
    press.disabled = !value || control.complete === false;
  }, {placeholder: t('pagesCommon.yourAnswer'), ariaLabel: q.question});
  press.disabled = !value || control.complete === false;
  press.addEventListener('click', () => save(q, value, row));
  side.append(control, press);
  row.append(words, side);
  return row;
}

/** Draws the card of the answers that would help most, from the open questions already read (jobs-questions.js questionsNow); hidden when none can be answered on the spot. */
export function drawHelpful() {
  const card = $('setting-asks');
  if (!card) return;
  const all = askable(questionsNow()), top = all.slice(0, MOST);
  showOnTab($('setting-asks'), top.length > 0);
  const head = el('div', 'known-asks-head'), words = el('div');
  words.append(el('h3', '', t('screenAboutYou.helpMost', {count: top.length})), el('p', 'muted small', t('screenAboutYou.helpLead')));
  head.append(words);
  if (all.length > MOST) {
    const more = Object.assign(el('button', 'secondary small-btn', t('screenAboutYou.seeAll', {n: all.length})), {type: 'button', id: 'answers-review-go'});
    more.dataset.feature = 'questions';   // feature-signals.js
    more.addEventListener('click', () => openDrawerAt({queue: (questionsNow().learned || []).includes(all[0]) ? 'learned' : 'details', start: all[0].key}));
    head.append(more);
  }
  card.replaceChildren(head, ...top.map(askRow));
}
document.addEventListener?.('questions-read', drawHelpful);
