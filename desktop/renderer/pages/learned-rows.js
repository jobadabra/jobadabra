// The rows of Profile → What we learned: one look for a question to check and for a saved answer (its topic, the answer in general words, the form it came from, its state, its buttons), the panel of an open
// row (the person's exact words and their form), and the one-press answers of a question to check.
// Why (owner, 24 Dec 2026, on the picture: "Yes, with the 2 changes"): what waits comes first and is settled on its row; "Yes, that's right" is an orange outline; a use count only when it was counted.
// Invariants: a press saves or sets aside this one question and says how it ended (a toast); nothing here deletes: that is a change of the save bar, like every edit of this page.
// Guarded by test/unit/renderer/learned-rows.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {chip as tag, el, toggleOnBar} from '../components.js';
import {SHOWN, shortDay} from '../learning-evidence.js';
import {markFor} from '../question-kind.js';
import {alsoKeys} from '../question-wordings.js';
import {settingDone} from '../setting-save.js';
import {loadQuestions} from './jobs-questions.js';

const TARGET = {view: 'settings', section: 'profile'};
const dayOf = at => shortDay(new Date(at).toISOString().slice(0, 10));
const joined = parts => parts.filter(Boolean).join(' · ');

/** A small button of a row. look: 'secondary' | 'secondary is-signal' (the row's main action, an orange outline) | 'danger-outline'. */
export function rowButton(label, press, look = 'secondary') {
  const button = Object.assign(el('button', `${look} small-btn`, label), {type: 'button'});
  button.addEventListener('click', event => { event.stopPropagation(); press(button); });
  return button;
}

/** Where a record comes from, in one line: "You told Acme · 18 Dec", else the newest form it was read on; then "used in N forms" when some form quoted it. '' when nothing is known. */
export function sourceLine({words = [], fills = [], used = 0, guess = false}) {
  const [said] = words, [fill] = fills;
  const from = said ? joined([said.company ? t('pagesLearned.youTold', {company: said.company}) : t('pagesLearned.youToldUs'), dayOf(said.at)])
    : fill ? joined([t(guess ? 'pagesLearned.ourSuggestion' : 'pagesLearned.fromForm', {company: fill.company}), shortDay(fill.day)]) : '';
  return joined([from, used ? t('pagesLearned.usedIn', {count: used}) : '']);
}

// The forms that taught a record, each opening its fill in Reports (owner, 28 Oct 2026: "Acme · 26 Oct", max 3 then +N).
function formChips(fills) {
  const box = el('div', 'chip-row qa-evidence');
  box.append(...fills.slice(0, SHOWN).map(fill => {
    const go = Object.assign(el('button', 'chip-button', joined([fill.company, shortDay(fill.day)])), {type: 'button', title: t('pagesActivityMore.formFillReports')});
    go.addEventListener('click', event => { event.stopPropagation(); import('./form-fill-link.js').then(link => link.showFormFill(fill.id)); });   // Why (B2b, 28 Oct 2026): Reports binds the window when loaded; read on press, like openDrawer
    return go;
  }));
  if (fills.length > SHOWN) box.append(tag(`+${fills.length - SHOWN}`, {title: fills.slice(SHOWN).map(fill => fill.company).join(', ')}));
  return box;
}

/** What an open row shows first: the exact words typed, each with its form, and the forms that taught the record; null when neither is known. */
export function sourcePanel({words = [], fills = []}) {
  if (!words.length && !fills.length) return null;
  const list = el('dl', 'qa-source'), line = (name, value) => list.append(el('dt', 'muted', name), el('dd', '', value));
  for (const said of words.slice(0, SHOWN)) {
    line(t('pagesLearned.youWrote'), `“${said.words}”`);
    line(t('pagesLearned.onForm'), joined([said.company, dayOf(said.at), said.label]));
  }
  if (fills.length) line(t('pagesLearned.forms'), formChips(fills));
  return list;
}

/** One row. `panel`: the nodes under it while it is open; `toggle`: what a press anywhere on the row does. -> [the row, its panel]. */
export function learnedRow({title, value = '', quiet = false, under = '', state = null, buttons = [], panel = null, toggle, waits = false}) {
  const row = el('div', `qa-row is-said${panel ? ' is-open' : ''}${waits ? ' is-waiting' : ''}`), words = el('div', 'qa-words'), side = el('div', 'qa-side');
  words.append(Object.assign(el('b', 'qa-title', title), {title}));   // long questions clamp to two lines (CSS); the whole one on hover and in the open row
  if (value) words.append(Object.assign(el('span', quiet ? 'qa-said muted' : 'qa-said', value), {title: value}));
  if (under) words.append(el('span', 'muted small', under));
  if (state) side.append(state);
  side.append(...buttons);
  row.append(words, side);
  toggleOnBar(row, toggle);
  if (!panel) return [row];
  const box = el('div', 'qa-panel');
  box.append(...panel.filter(Boolean));
  return [row, box];
}

async function settle(button, call, done) {
  const row = button.parentNode;
  row.querySelectorAll('button').forEach(each => { each.disabled = true; });
  const result = await call().catch(error => ({ok: false, error: error.message}));
  settingDone(result, {done, target: TARGET});
  if (!result?.ok) { row.querySelectorAll('button').forEach(each => { each.disabled = false; }); return; }
  document.dispatchEvent(new Event('question-answered'));   // the pages that show saved lines read them again
  await loadQuestions({force: true}).catch(() => {});
}
/** "Yes, that's right": the suggested answer is saved as the person's own, by the drawer's one save. */
export const confirmAnswer = q => button => settle(button, () => window.pilot.answerQuestion(q.answerKey || q.key, q.proposal, markFor(q.format), ...(!q.answerKey && q.also?.length ? [{also: alsoKeys(q)}] : [])), t('pagesCommon.saved'));
/** "Don't ask again": the drawer's dismissal, brought back there. */
export const setAside = q => button => settle(button, () => window.pilot.dismissQuestion(q.key, q.question, true), t('pagesLearned.setAside'));
