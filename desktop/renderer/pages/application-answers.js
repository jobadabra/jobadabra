// Settings → Profile → What we learned (was Application answers; owner, 28 Oct 2026: "What we learned about you"; spec
// docs/superpowers/specs/2026-10-28-what-we-learned-design.md): one card, one list, one save bar. A search and All · New (n) · Confirmed (n); New rows are What
// we learned's drawer list itself (pages/jobs-questions.js questionsNow().learned: one count everywhere), each opening the drawer at it; Confirmed rows are the
// answered lines of the answers page, a small header per section, opened in place ("Editing", the answer control of its kind, "Answer as" under Advanced
// options). Why (28 Oct 2026, owner: "Saved answers… doesn't make sense at all. It's getting dropped. Same for [Website-specific questions] since we have
// Form fills"): no Saved answers box and no site rules here; site rules stay in Form knowledge, used by fills. The page's own intro (the paragraphs at its top)
// is not shown. Never the not-answered mark on screen (renderer/answers-model.js). Same on every store: block edits through
// pages/outline-tab.js. Guarded by test/unit/renderer/answers-layout.test.js and test/unit/renderer/profile-tabs-render.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {kept} from '../view-memory.js';
import {chip as tag, el, pill, toggleOnBar} from '../components.js';
import {icon} from '../icons.js';
import {changeFor, kindChange, lineFor, matches, sections, shown} from '../answers-model.js';
import {profileBar} from './profile-save-bar.js';
import {outlineTab} from './outline-tab.js';
import {isStyle} from './letter-style.js';
import {isFileQuestion, keyOf} from '../question-filter.js';
import {countText, loadQuestions, questionsNow} from './jobs-questions.js';
import {fromDetailsLine} from '../answered-from-details.js';
import {appendDesktopAiOffer, readConnection} from './desktop-ai.js';
import {mountDesktopAiChanges} from './desktop-ai-changes.js';
import {askWords} from '../question-nav.js';
import {formatFor, markFor, markOf} from '../question-kind.js';
import {answerControl, kindPicker} from '../question-control.js';
import {input, labelled, select} from './form-controls.js';
import {SHOWN, evidenceFor, shortDay} from '../learning-evidence.js';
import {answersData} from '../feedback-data.js';

const TEXT = 'answers';
const VIEWS = ['all', 'new', 'confirmed'];
const savedView = {review: 'new', saved: 'confirmed'}[kept('answers-view')] || kept('answers-view');   // the names of before 28 Oct 2026
const filters = {query: '', view: VIEWS.includes(savedView) ? savedView : 'all'};
const opened = new Set();   // rows shown open (answer ids, review keys)
const drafts = new Map();   // answer id → the value typed; new questions under `new-<n>`: {section, question, value}
let added = 0, tab = null, keptFormats = {}, queueAsked = false, lastView = null;
document.addEventListener?.('questions-read', () => lastView?.redraw());
const kinds = new Map();   // answer id → the kind the person picked ("Answer as"), written with the question

const valueOf = item => drafts.get(item.id) ?? item.value;
let evidence = new Map();   // learning question key -> the Form fills that taught it (renderer/learning-evidence.js), read once per load

// Why (PR B2b, owner 28 Oct 2026: "Acme · 26 Oct", max 3 then +N, each opens that Form fill): a row's state pill, then the fills that taught it.
function stateAndEvidence(state, question) {
  const fills = evidence.get(keyOf(question)) || [];
  if (!fills.length) return state;
  const box = el('div', 'chip-row qa-evidence');
  box.append(state, ...fills.slice(0, SHOWN).map(fill => {
    const go = Object.assign(el('button', 'chip-button', [fill.company, shortDay(fill.day)].filter(Boolean).join(' · ')), {type: 'button', title: t('pagesActivityMore.formFillReports')});
    go.addEventListener('click', event => { event.stopPropagation(); import('./form-fill-link.js').then(link => link.showFormFill(fill.id)); });   // Why (B2b, 28 Oct 2026): Reports binds the window when loaded; read on press, like openDrawer
    return go;
  }));
  if (fills.length > SHOWN) box.append(tag(`+${fills.length - SHOWN}`, {title: fills.slice(SHOWN).map(fill => fill.company).join(', ')}));
  return box;
}
async function readEvidence() {
  const [fills, learned] = await Promise.all([window.pilot.formFills?.().catch(() => null), window.pilot.learnedLabels?.().catch(() => null)]);
  evidence = evidenceFor(fills?.runs || [], learned || {});
  lastView?.redraw();
}
const missing = item => item.open && !item.optional && !valueOf(item);

// The kind a row is answered with: the person's pick, else its mark in the store, else what this Mac kept (a fill's reading, else the AI's one judgment).
const formatOf = item => kinds.get(item.id) || formatFor({marked: item.mark, kept: keptFormats[keyOf(item.question)]});
const sameMark = (a, b) => markOf(a || {}) === markOf(b || {});
function setAnswer(view, item, text) {
  const mark = item.kind === 'note' ? item.mark : markFor(formatOf(item)), markChanged = !sameMark(mark, item.mark);
  if (text === item.value && !markChanged) { drafts.delete(item.id); view.undo(TEXT, changeFor(item, text)); } else { drafts.set(item.id, text); view.change(TEXT, changeFor(item, text, mark)); }
  if (item.kind === 'cell') { if (markChanged) view.change(TEXT, kindChange(item, mark)); else view.undo(TEXT, kindChange(item, mark)); }
}
// One row's answer control and its "Answer as" choice.
function answerField(view, item, placeholder) {
  return answerControl(formatOf(item), valueOf(item), text => setAnswer(view, item, text), {placeholder, ariaLabel: item.question || t('pagesCommon.note')});
}
function kindField(view, item) {
  return kindPicker(formatOf(item).kind, kind => {
    const before = formatOf(item);
    kinds.set(item.id, formatFor({marked: {kind, options: kind === before.kind ? before.options : [], list: kind === before.kind ? before.list : ''}, kept: keptFormats[keyOf(item.question)]}));
    setAnswer(view, item, valueOf(item));
    view.redraw();
  });
}

// Why (4 Nov 2026, #3152): the chevron and the bar of a row. Kept out of row() so its complexity does not grow (tools/clean-code-js.mjs: an old function over the limit may not grow).
// A row with no answer control (`field`) does what its button does (`run`); one with a control opens or closes in place.
const isOpenRow = (key, field) => !!field && opened.has(key);
function rowToggle(view, {key, field, run, isOpen}) {
  if (!field) return () => run?.();
  return () => { if (isOpen) opened.delete(key); else opened.add(key); view.redraw(); };
}

// The answer cell shares the row's states without mixing its display choice into editing controls.
function answerCell({isOpen, status, value, optional}) {
  if (isOpen) return pill(t('pagesStatus.editing'), 'signal');
  if (status && !value) return status;
  const text = value ? shown(value) : optional ? t('pagesStatus.optional') : t('pagesCommon.notSet');
  return el('span', value ? 'qa-value' : 'qa-value muted', text);
}

// One row: chevron · question (and its hint) · its answer or "Not set"; a row that needs an answer keeps "Add answer". Open: "Editing", the answer
// field, and "Answer as" folded under Advanced options (the kind is read from forms or the AI; the picker only corrects it).
function row(view, {key, title, under, value, needs, field, kind = null, optional = false, button = needs, status = null, chip = null, action = t('pagesCommon.addAnswer'), run = null}) {
  // Why (4 Nov 2026, #3152, the AI user agent: a New learned question's chevron threw a TypeError and left the list empty): only a row with an answer control (`field`) opens in place;
  // a row with none (a New one, answered in the review drawer) does with its chevron and its bar what its button does, and is never open.
  const isOpen = isOpenRow(key, field);
  const head = el('div', `qa-row${isOpen ? ' is-open' : ''}${button ? '' : ' no-action'}`);
  const toggle = rowToggle(view, {key, field, run, isOpen});
  const chevron = Object.assign(el('button', 'link qa-chevron', icon('chevron')), {type: 'button', ariaLabel: isOpen ? t('pagesCommon.close') : t('pagesCommon.open')});
  chevron.classList.add('is-bar-chevron');
  chevron.addEventListener('click', toggle);
  toggleOnBar(head, toggle);
  const words = el('div', 'qa-words');
  words.append(Object.assign(el('b', 'qa-title', title), {title}));   // long questions clamp to two lines (CSS); the whole one on hover and in the open row
  if (under) words.append(el('span', 'muted small', under));
  if (chip && !isOpen) words.append(chip);   // New / Confirmed / Guessed sits under the question: the row grid keeps its columns (it wrapped as a 5th cell)
  head.append(chevron, words, answerCell({isOpen, status, value, optional}));
  if (button) {
    const press = Object.assign(el('button', 'secondary qa-add', action), {type: 'button'});
    press.addEventListener('click', () => (run ? run() : (opened.add(key), view.redraw())));
    head.append(press);
  }
  if (!isOpen) return [head];
  const edit = el('div', 'qa-edit');
  edit.append(labelled(t('pagesCommon.yourAnswer'), field()));
  const advanced = el('details', 'plain qa-advanced');
  advanced.append(el('summary', 'link', t('pagesStatus.advanced')));
  if (kind) advanced.append(labelled(t('pagesStatus.answerAs'), kind()));
  advanced.append(el('p', 'muted small', t('pagesStatus.emptyStays')));
  edit.append(advanced);
  return [head, edit];
}

// Why a drawer row is there (mockup 04, from what the row already holds): an answer to accept, a saved answer to check, or none yet.
// Why (owner's screen, 23 Dec 2026): a row with nothing saved offered Review, with nothing to review.
const NOTHING_SAVED = new Set(['open', 'missing', 'contact']);   // lib/details-review.js kinds
const statusOf = row => (row.proposal ? {label: t('pagesStatus.suggestedAnswer'), tone: 'signal', action: t('pagesCommon.review'), glyph: 'sparkle'}
  : row.details && !NOTHING_SAVED.has(row.details.kind) ? {label: askWords(row.details, t('pagesStatus.reviewSaved')), tone: 'info', action: t('pagesCommon.review'), glyph: 'info'} : {label: row.details?.kind === 'contact' ? askWords(row.details) : t('pagesCommon.missingAnswer'), tone: 'warn', action: t('pagesCommon.addAnswer'), glyph: 'bang-circle'});
// A status pill leads with its icon (mockup 04), so the kind reads before the words.
const statusPill = (label, tone, glyph) => { const node = pill(label, tone); node.prepend(icon(glyph)); return node; };
// A question saved by a build before 17 Oct 2026 was cut at 120 characters (#1281): said under it, never guessed back.
const cutShort = question => String(question || '').length >= 118 && String(question).length <= 120 && /[\p{L}\p{N}]$/u.test(question);
// A question as a row's title: a cut one ends in "…" (never mid-word with nothing after), and every row that shows it says why (saved and Needs review alike).
const titleOf = question => (cutShort(question) ? `${shown(question)}…` : shown(question));
const cutNote = question => (cutShort(question) ? t('pagesExtraCommon.olderVersionCut') : '');
const openDrawer = start => import('./question-review.js').then(review => review.openQuestionReview({queue: 'learned', start}));
// A section's notes (an instruction for the AI, not an answer: owner, 17 Oct 2026) folded in one row; still on the page and still sent to the AI.
function noteFold(notes) {
  const fold = el('details', 'plain qa-note-fold');
  fold.append(el('summary', 'muted small', t('pagesDynamicSetup.m63', {"value1": t('pagesDynamicSetup.paragraphs', {count: notes.length})})),
    ...notes.map(note => el('p', 'muted small qa-note', shown(note.value || note.text))));
  return fold;
}
const answerRow = (view, item, chip = null) => row(view, {key: item.id, button: false, chip, title: item.kind === 'note' ? t('pagesCommon.note') : titleOf(item.question),
  under: [item.asked ? t('pagesDynamicSetup.m64', {"asked": item.asked}) : item.kind === 'note' ? '' : shown(item.hint), item.guess && !drafts.has(item.id) ? t('pagesExtraCommon.unconfirmedGuess') : '', cutNote(item.question)].filter(Boolean).join(' · '), value: valueOf(item), needs: missing(item), optional: item.optional,
  field: () => (item.kind === 'note' ? input(valueOf(item), text => setAnswer(view, item, text), {placeholder: t('pagesCommon.yourAnswer'), ariaLabel: t('pagesCommon.note')}) : answerField(view, item, item.hint ? `e.g. ${shown(item.hint)}` : t('pagesCommon.yourAnswer'))),
  kind: item.kind === 'note' ? null : () => kindField(view, item)});

function newQuestion(view, key, list) {
  const draft = drafts.get(key);
  const after = () => (list.find(section => section.title === draft.section) || list[list.length - 1])?.after;
  const sync = () => { view.undo(TEXT, {op: 'insert', key}); if (draft.question.trim() && after()) view.change(TEXT, {op: 'insert', after: after(), key, lines: [lineFor(draft.question, draft.value)]}); };
  const edit = el('div', 'qa-edit is-new form-grid cols-3');
  edit.append(labelled(t('pagesStatus.question'), input(draft.question, value => { draft.question = value; sync(); }, {placeholder: t('pagesStatus.formsAsk')})),
    labelled(t('pagesCommon.answer'), input(draft.value, value => { draft.value = value; sync(); }, {placeholder: t('pagesStatus.leftEmpty')})),
    labelled(t('pagesCommon.section'), select(list.map(section => [section.title, section.title || t('pagesCommon.answers')]), draft.section, value => { draft.section = value; sync(); }, t('pagesCommon.section'))));
  return edit;
}

// The search and All (n) · New (n) · Confirmed (n).
function toolbar(view, into, counts) {
  const bar = el('div', 'toolbar');
  const search = Object.assign(el('input', ''), {type: 'search', placeholder: t('pagesStatus.searchLearned'), value: filters.query, ariaLabel: t('pagesStatus.searchLearnedAria')});
  search.addEventListener('input', () => { filters.query = search.value; const at = search.selectionStart; view.redraw(); const again = into.querySelector('input[type=search]'); again?.focus(); again?.setSelectionRange(at, at); });
  const box = el('label', 'search-box');
  box.append(icon('search'), search);
  const views = el('div', 'segmented');
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', t('pagesCommon.show'));
  for (const [key, name] of [['all', t('pagesStatus.all')], ['new', t('pagesCommon.new')], ['confirmed', t('pagesCommon.confirmed')]]) {
    const button = Object.assign(el('button', key === filters.view ? 'is-active' : '', name), {type: 'button'});
    button.dataset.view = key;
    if (counts[key]) button.append(' ', pill(String(counts[key]), key === 'new' ? 'info' : 'neutral'));
    button.addEventListener('click', () => { filters.view = key; kept('answers-view', key); wanted = null; view.redraw(); });
    views.append(button);
  }
  bar.append(box, views);
  into.append(bar);
}

// The page's own words about itself (the paragraphs at its top, before any section, its title aside) are for who reads it in Notion: not shown here (owner's screen, 23 Dec 2026).
// Only paragraphs: an answer line up there stays an answer. A page with no section is all answers.
function introOf(items) {
  const from = items[0]?.type === 'heading_1' ? 1 : 0, end = items.findIndex((item, at) => at >= from && /^heading_/.test(item.type));
  return new Set(end < 0 ? [] : items.slice(from, end).filter(item => item.type === 'paragraph').map(item => item.id));
}

function draw(view, into) {
  const all = sections(view.items[TEXT] || []).filter(section => !isStyle(section.title));   // the letter style is the Cover letter tab's (letter-style.js)
  const intro = introOf(view.items[TEXT] || []), list = all.map(section => ({...section, items: section.items.filter(item => !intro.has(item.id))})).filter(section => section.items.length);

  // New: What we learned's drawer list itself (one count everywhere: the Jobs card, the tab, the drawer; owner, 28 Oct 2026).
  lastView = view;
  if (!questionsNow().read && !queueAsked) { queueAsked = true; loadQuestions().catch(() => {}); }
  const learned = questionsNow().learned, fromDetails = questionsNow().fromDetails || 0;
  const fresh = learned.filter(each => matches({question: each.question, value: each.details?.line || ''}, {query: filters.query}));
  // Confirmed: the answered lines (an empty optional or unanswered line is neither: forms ask it again, and it is New once a form asks it). Why (28 Oct 2026,
  // spec AC2): a line the AI judged a Your details fact, one job's or consent (questionsNow().notLearned, lib/question-lists.js) is no learning: not listed.
  const notLearned = new Set((questionsNow().notLearned || []).map(keyOf));
  // Why (PR B2; the CV file: owner's screen, 23 Dec 2026): not Confirmed are the CV file (uploaded from the Profile, never an answer) and a line a form fill wrote that no one checked yet (new, two answers: renderer/answers-model.js; it is a New row, lib/details-review.js taught). A guess stays here, Guessed.
  const confirmed = list.map(section => ({section, items: section.items.filter(item => item.kind !== 'note' && !isFileQuestion(item.question) && !['new', 'conflict'].includes(item.state) && valueOf(item) && !missing(item) && !notLearned.has(keyOf(item.question))
    && matches({...item, value: valueOf(item), open: false}, {query: filters.query}))}));
  const confirmedCount = confirmed.reduce((sum, each) => sum + each.items.length, 0);
  toolbar(view, into, {all: learned.length + confirmedCount, new: learned.length, confirmed: confirmedCount});
  for (const key of [...drafts.keys()].filter(k => String(k).startsWith('new-'))) into.append(newQuestion(view, key, list));

  if (filters.view === 'all' && learned.length) {
    const banner = el('div', 'notice qa-banner');
    const go = Object.assign(el('button', 'primary small-btn', t('pagesCommon.check')), {type: 'button', id: 'answers-review-go'});
    go.dataset.feature = 'questions';   // feature-signals.js
    go.addEventListener('click', () => openDrawer());   // one review flow, the Jobs card's drawer
    const words = el('span', 'qa-banner-words');   // mockup 04: the icon, the count bold
    words.append(icon('sparkle'), el('b', '', countText.learned(learned.length)));
    banner.append(words, go);
    into.append(banner);
    appendDesktopAiOffer(into);   // the Claude or ChatGPT desktop app can answer them (pages/desktop-ai.js)
  }
  mountDesktopAiChanges(into, filters.view === 'all', () => { tab?.load(); });   // the desktop AI's change list under the banner (pages/desktop-ai-changes.js)

  const box = el('section', 'answer-item qa-section qa-learned');
  if (filters.view !== 'confirmed') {
    for (const each of fresh) {
      const sure = statusOf(each);
      box.append(...row(view, {key: `new:${each.key}`, title: titleOf(each.question), under: [each.company, each.details?.line, cutNote(each.question)].filter(Boolean).join(' · '),
        value: '', needs: true, status: statusPill(sure.label, sure.tone, sure.glyph), chip: stateAndEvidence(each.details?.kind === 'conflict' ? pill(t('pagesStatus.twoAnswers'), 'warn') : pill(t('pagesCommon.new'), 'info'), each.question), action: sure.action, run: () => openDrawer(each.key)}));
    }
  }
  if (filters.view !== 'new') {
    if (fromDetails) box.append(el('p', 'muted small qa-from-details', t('pagesDynamicSetup.m65', {"fromDetailsLine": fromDetailsLine(fromDetails)})));
    for (const {section, items} of confirmed) {
      const notes = filters.query ? [] : section.items.filter(item => item.kind === 'note');
      if (!items.length && !notes.length) continue;
      box.append(el('h5', 'qa-group', shown(section.title) || t('pagesCommon.answers')));
      if (notes.length) box.append(noteFold(notes));
      for (const item of items) box.append(...answerRow(view, item, stateAndEvidence(item.guess ? pill(t('pagesActivityMore.guessed'), 'info') : pill(t('pagesCommon.confirmed'), 'good'), item.question)));   // a guess is not confirmed (spec: states)
    }
  }
  const shownRows = (filters.view !== 'confirmed' ? fresh.length : 0) + (filters.view !== 'new' ? confirmedCount : 0);
  if (!shownRows) box.append(el('p', 'muted qa-empty', filters.query ? t('pagesActivityMore.nothingSearch')
    : filters.view === 'new' ? t('pagesActivityMore.answersComplete') : t('pagesActivityMore.learnAsApply')));
  into.append(box);
}

export function addQuestion() {
  const key = `new-${++added}`;
  const list = sections(tab?.items(TEXT) || []);
  drafts.set(key, {section: list[list.length - 1]?.title || '', question: '', value: ''});
  tab?.redraw();
}
// The question review's "Saved answers" / "View source": the tab opens searched for that answer.
let wanted = null;   // the view a jump named (Confirmed, New), used by the next load instead of All
/** Plan an explicit answer-search jump; omitted view opens All, while data refresh preserves the selected view. */
export function searchAnswers(query = '', view = null) { filters.query = String(query || ''); wanted = view || 'all'; }

/** What "Send feedback" carries from this tab (renderer/feedback-data.js): the questions as drawn, with their ids, fields, saved values and verdicts, and the ones still to check. */
export function screenData() {
  if (!lastView) return null;
  return answersData({sections: sections(lastView.items[TEXT] || []).filter(section => !isStyle(section.title)), learned: questionsNow().learned || [], view: filters.view, query: filters.query,
    kindOf: item => formatOf(item)?.kind || ''});
}

export async function loadApplicationAnswers() {
  const node = document.getElementById('answers-body');
  if (!node) return;
  if (!tab || tab.node !== node) {
    tab = {...outlineTab('answers', [TEXT], node, draw, {onReset: () => { drafts.clear(); kinds.clear(); opened.clear(); },
      bar: profileBar(), tab: 'answers', label: t('pagesCommon.learned')}), node};
  }
  const named = wanted;
  // Why (2026-10-27, owner; views All / New / Confirmed since 28 Oct 2026; 22 Dec 2026, A210: after a quit too): refreshing data keeps the selected view; an explicit jump can change it.
  if (VIEWS.includes(named)) { filters.view = named; kept('answers-view', named); }
  readConnection().catch(() => {});   // the banner and the Changes strip show the AI's state (pages/desktop-ai-connect.js)
  readEvidence().catch(() => {});   // the chips come when the fills are read (a Notion store takes a few seconds)
  await tab.load();
  if (named) { setTimeout(() => { if (wanted === named) wanted = null; }, 2000); node.querySelector('.segmented')?.scrollIntoView?.({block: 'nearest'}); }   // later loads of the same jump keep it
}
