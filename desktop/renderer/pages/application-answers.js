// Settings → Profile → What we learned (was Application answers; owner, 28 Oct 2026: "What we learned about you"; spec
// docs/superpowers/specs/2026-10-28-what-we-learned-design.md): one card, one list, one save bar. A search and All · To check (n) · Confirmed (n). To check: What we learned's drawer list itself
// (pages/jobs-questions.js questionsNow().learned: one count everywhere), settled on its row or in the drawer. Below: the answered lines of the answers page, each with the form it came from; a row opens in
// place on the person's exact words, then Change (the answer control of its kind, "Answer as" under Advanced options), "Undo, ask me again" and Delete. The rows: pages/learned-rows.js.
// Why (owner, 24 Dec 2026, "Yes, with the 2 changes" on the picture; 23 Dec: "What we learned" is "custom specific knowledge the application learns about the candidate through applying"): facts any job asks
// for are Your details'. Invariant: every saved answer of the page shows here: one that is no learning (a permit, pay, one job's, a consent) is in the folded "Other saved answers", never left out.
// Why (28 Oct 2026, owner: "Saved answers… doesn't make sense at all"): no site rules here; they stay in Form knowledge, used by fills. The page's own intro (the paragraphs at its top)
// is not shown. Never the not-answered mark on screen (renderer/answers-model.js). Same on every store: block edits through
// pages/outline-tab.js. Guarded by test/unit/renderer/answers-layout.test.js and test/unit/renderer/profile-tabs-render.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {kept} from '../view-memory.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {changeFor, kindChange, lineFor, matches, sections, shown} from '../answers-model.js';
import {outlineTab} from './outline-tab.js';
import {isStyle} from './letter-style.js';
import {isFileQuestion, keyOf} from '../question-filter.js';
import {loadQuestions, questionsNow} from './jobs-questions.js';
import {confirmAnswer, learnedRow, rowButton, setAside, sourceLine, sourcePanel} from './learned-rows.js';
import {profileBar} from './profile-save-bar.js';
import {appendDesktopAiOffer, readConnection} from './desktop-ai.js';
import {mountDesktopAiChanges} from './desktop-ai-changes.js';
import {askWords} from '../question-nav.js';
import {formatFor, markFor, markOf} from '../question-kind.js';
import {answerControl, kindPicker} from '../question-control.js';
import {input, labelled, select} from './form-controls.js';
import {evidenceFor} from '../learning-evidence.js';
import {usedIn} from '../learned-used.js';
import {answersData} from '../feedback-data.js';

const TEXT = 'answers';
const VIEWS = ['all', 'new', 'confirmed'];
const savedView = {review: 'new', saved: 'confirmed'}[kept('answers-view')] || kept('answers-view');   // the names of before 28 Oct 2026
const filters = {query: '', view: VIEWS.includes(savedView) ? savedView : 'all'};
const opened = new Set(), editing = new Set();   // rows shown open (answer ids), and those with their answer control
const removed = new Set();   // answers to delete once the page is saved
let otherOpen = false;
const drafts = new Map();   // answer id → the value typed; new questions under `new-<n>`: {section, question, value}
let added = 0, tab = null, keptFormats = {}, queueAsked = false, lastView = null;
document.addEventListener?.('questions-read', () => lastView?.redraw());
const kinds = new Map();   // answer id → the kind the person picked ("Answer as"), written with the question

const valueOf = item => drafts.get(item.id) ?? item.value;
let evidence = new Map(), sources = {words: {}, quotes: []};   // learning question key -> the Form fills that taught it (renderer/learning-evidence.js); the words typed and the lines quoted (lib/learned-sources-handlers.js). Read once per load
const behind = (question, value = '') => ({fills: evidence.get(keyOf(question)) || [], words: sources.words?.[keyOf(question)] || [], used: usedIn(sources.quotes, question, value)});
async function readEvidence() {
  const [fills, learned, from] = await Promise.all([window.pilot.formFills?.(), window.pilot.learnedLabels?.(), window.pilot.learnedSources?.()].map(read => Promise.resolve(read).catch(() => null)));
  evidence = evidenceFor(fills?.runs || [], learned || {});
  sources = from || {words: {}, quotes: []};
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

// The answer control of an open row, and "Answer as" folded under Advanced options (the kind is read from forms or the AI; the picker only corrects it).
function editor(view, item) {
  const note = item.kind === 'note', edit = el('div', 'qa-edit'), advanced = el('details', 'plain qa-advanced');
  edit.append(labelled(t('pagesCommon.yourAnswer'), note ? input(valueOf(item), text => setAnswer(view, item, text), {placeholder: t('pagesCommon.yourAnswer'), ariaLabel: t('pagesCommon.note')})
    : answerField(view, item, item.hint ? `e.g. ${shown(item.hint)}` : t('pagesCommon.yourAnswer'))));
  advanced.append(el('summary', 'link', t('pagesStatus.advanced')));
  if (!note) advanced.append(labelled(t('pagesStatus.answerAs'), kindField(view, item)));
  advanced.append(el('p', 'muted small', t('pagesStatus.emptyStays')));
  edit.append(advanced);
  return edit;
}
// "Undo, ask me again" empties the answer (its question is open again); Delete takes the line away. Both are changes of the save bar: nothing goes before Save, and Discard brings all back.
const removal = item => ({op: 'remove', id: item.id, was: item.text});
function drop(view, item) { setAnswer(view, item, item.value); removed.add(item.id); view.change(TEXT, removal(item)); view.redraw(); }
function askAgain(view, item) { setAnswer(view, item, ''); editing.delete(item.id); view.redraw(); }
function keepIt(view, item) { removed.delete(item.id); view.undo(TEXT, removal(item)); setAnswer(view, item, item.value); view.redraw(); }
const leaving = item => (removed.has(item.id) ? t('pagesLearned.willGo') : drafts.get(item.id) === '' && !editing.has(item.id) ? t('pagesLearned.willAsk') : '');

function openPanel(view, item) {
  if (leaving(item)) return null;
  const bar = el('div', 'qa-panel-actions');
  if (!editing.has(item.id)) bar.append(rowButton(t('pagesLearned.change'), () => { editing.add(item.id); view.redraw(); }));
  bar.append(rowButton(t('pagesLearned.askAgain'), () => askAgain(view, item)));
  if (item.kind === 'line') bar.append(rowButton(t('pagesLearned.remove'), () => drop(view, item), 'danger-outline'));   // a table's row has no line of its own to take away (lib/text-outline-handlers.js)
  return [sourcePanel(behind(item.question)), editing.has(item.id) ? editor(view, item) : null, bar];
}

// Why a drawer row is there (mockup 04, from what the row already holds): an answer to accept, a saved answer to check, or none yet.
// Why (owner's screen, 23 Dec 2026): a row with nothing saved offered Review, with nothing to review.
const NOTHING_SAVED = new Set(['open', 'missing', 'contact']);   // lib/details-review.js kinds
const statusOf = row => (row.proposal ? {label: t('pagesStatus.suggestedAnswer'), tone: 'signal', action: t('pagesCommon.review'), glyph: 'sparkle'}
  : row.details && !NOTHING_SAVED.has(row.details.kind) ? {label: askWords(row.details, t('pagesStatus.reviewSaved')), tone: 'info', action: t('pagesCommon.review'), glyph: 'info'} : {label: row.details?.kind === 'contact' ? askWords(row.details) : t('pagesCommon.missingAnswer'), tone: 'warn', action: t('pagesCommon.addAnswer'), glyph: 'bang-circle'});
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
const statePill = item => (item.guess ? pill(t('pagesLearned.ourGuess'), 'info') : item.state === 'conflict' ? pill(t('pagesStatus.twoAnswers'), 'warn') : item.state === 'new' ? pill(t('pagesCommon.new'), 'info') : pill(t('pagesCommon.confirmed'), 'good'));
// A saved answer. A press on the row opens it on where it came from; Change opens it on its answer control.
function answerRow(view, item) {
  const value = valueOf(item), going = leaving(item), isOpen = opened.has(item.id) && !going, from = behind(item.question, value);
  const close = () => { opened.delete(item.id); editing.delete(item.id); view.redraw(); };
  const open = edit => { opened.add(item.id); if (edit) editing.add(item.id); view.redraw(); };
  const button = going ? rowButton(t('pagesLearned.keep'), () => keepIt(view, item)) : isOpen ? rowButton(t('pagesCommon.close'), close) : rowButton(t('pagesLearned.change'), () => open(true));
  return learnedRow({title: titleOf(item.question), value: going || shown(value), quiet: !!going, under: [sourceLine({...from, guess: item.guess}), cutNote(item.question)].filter(Boolean).join(' · '),
    state: isOpen && editing.has(item.id) ? pill(t('pagesStatus.editing'), 'signal') : statePill(item), buttons: [button], panel: isOpen ? openPanel(view, item) : null, toggle: () => (going ? null : isOpen ? close() : open(false))});
}

// A question of the drawer's list: a suggestion is confirmed on its row; one with nothing saved is answered in the drawer or set aside; a saved answer to check opens there.
function checkRow(each) {
  const {proposal, details = {}} = each, review = () => openDrawer(each.key), from = behind(each.question), sure = statusOf(each), none = !proposal && NOTHING_SAVED.has(details.kind || 'open');
  const guess = proposal && (details.guess || details.kind !== 'taught');
  const state = proposal ? pill(t(guess ? 'pagesLearned.ourGuess' : 'pagesCommon.new'), 'info') : details.kind === 'conflict' ? pill(t('pagesStatus.twoAnswers'), 'warn') : none ? pill(t('pagesLearned.oneQuestion'), 'info') : pill(sure.label, sure.tone);
  const buttons = proposal ? [rowButton(t('pagesLearned.right'), confirmAnswer(each), 'secondary is-signal'), rowButton(t('pagesLearned.change'), review)]
    : none ? [rowButton(t('pagesLearned.answer'), review), rowButton(t('pagesLearned.dontAsk'), setAside(each))] : [rowButton(sure.action, review)];
  const source = sourceLine({...from, guess}) || (each.company ? t('pagesLearned.askedBy', {company: each.company}) : '');
  return learnedRow({title: titleOf(each.question), value: proposal || (none ? each.hint : details.line) || '', quiet: !proposal, under: [source, cutNote(each.question)].filter(Boolean).join(' · '), state, buttons, toggle: review, waits: true});
}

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

// The search and All (n) · To check (n) · Confirmed (n).
function toolbar(view, into, counts) {
  const bar = el('div', 'toolbar');
  const search = Object.assign(el('input', ''), {type: 'search', placeholder: t('pagesStatus.searchLearned'), value: filters.query, ariaLabel: t('pagesStatus.searchLearnedAria')});
  search.addEventListener('input', () => { filters.query = search.value; const at = search.selectionStart; view.redraw(); const again = into.querySelector('input[type=search]'); again?.focus(); again?.setSelectionRange(at, at); });
  const box = el('label', 'search-box');
  box.append(icon('search'), search);
  const views = el('div', 'segmented');
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', t('pagesCommon.show'));
  for (const [key, name] of [['all', t('pagesStatus.all')], ['new', t('pagesLearned.toCheck')], ['confirmed', t('pagesCommon.confirmed')]]) {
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

  // To check: What we learned's drawer list itself (one count everywhere: the Jobs card, the tab, the drawer; owner, 28 Oct 2026).
  lastView = view;
  if (!questionsNow().read && !queueAsked) { queueAsked = true; loadQuestions().catch(() => {}); }
  const {learned} = questionsNow(), asked = new Set(learned.map(each => keyOf(each.question)));
  const fresh = learned.filter(each => matches({question: each.question, value: each.proposal || each.details?.line || ''}, {query: filters.query}));
  // The answered lines (an empty optional or unanswered line is none: forms ask it again, and it is to check once a form asks it), each once: not the ones to check above, not the CV file (uploaded from the
  // Profile, never an answer: owner's screen, 23 Dec 2026). A line no one checked stays here until it is above: a questions' read that fails hides nothing.
  const waiting = item => ['new', 'conflict', 'guess'].includes(item.state);
  const saved = list.flatMap(section => section.items).filter(item => item.kind !== 'note' && !isFileQuestion(item.question) && (valueOf(item) || leaving(item)) && !missing(item)
    && !(waiting(item) && asked.has(keyOf(item.question))) && matches({...item, value: valueOf(item), open: false}, {query: filters.query}));
  // Why (28 Oct 2026, spec AC2; 24 Dec 2026, owner's yes to the picture, "nothing they saved is deleted or moved"): what the AI judged a Your details fact, one job's or a consent (questionsNow().notLearned,
  // lib/question-lists.js) is no learning; it was left out of the tab and showed nowhere, so it is folded below.
  const notLearned = new Set((questionsNow().notLearned || []).map(keyOf)), isOther = item => notLearned.has(keyOf(item.question));
  const known = saved.filter(item => !isOther(item)), other = saved.filter(isOther), confirmed = known.filter(item => !waiting(item));
  toolbar(view, into, {all: learned.length + known.length, new: learned.length, confirmed: confirmed.length});
  for (const key of [...drafts.keys()].filter(k => String(k).startsWith('new-'))) into.append(newQuestion(view, key, list));
  if (filters.view !== 'confirmed') drawChecks(into, fresh, learned.length);
  if (filters.view !== 'new') {
    const rows = filters.view === 'confirmed' ? confirmed : known;
    if (rows.length) into.append(el('h4', 'qa-head', t('pagesLearned.toldUs')), listOf(rows.flatMap(item => answerRow(view, item))));
    if (!filters.query) into.append(...list.map(section => section.items.filter(item => item.kind === 'note')).filter(notes => notes.length).map(noteFold));
    if (other.length) into.append(otherFold(view, other));
  }
  if (!(filters.view !== 'confirmed' && fresh.length) && !(filters.view !== 'new' && (known.length || (filters.query && other.length)))) into.append(nothing());
  if (filters.view !== 'new') into.append(detailsLine());
  mountDesktopAiChanges(into, filters.view === 'all', () => { tab?.load(); });   // the desktop AI's change list, folded at the bottom (pages/desktop-ai-changes.js)
}

function listOf(rows, name = '') { const box = el('section', `answer-item qa-section qa-learned${name}`); box.append(...rows); return box; }

// What waits for the person, first; the drawer walks through all of it one by one.
function drawChecks(into, fresh, total) {
  if (!fresh.length) return;
  const head = el('div', 'qa-head-row');
  head.append(el('h4', 'qa-head', t('pagesLearned.toCheck')));
  if (total > 1) {
    const go = Object.assign(rowButton(t('pagesLearned.oneByOne'), () => openDrawer()), {id: 'answers-review-go'});
    go.dataset.feature = 'questions';   // feature-signals.js
    head.append(go);
  }
  into.append(head, listOf(fresh.flatMap(checkRow), ' is-checks'));
  if (filters.view === 'all') appendDesktopAiOffer(into);   // the Claude or ChatGPT desktop app can answer them (pages/desktop-ai.js)
}

// The saved answers that are no learning, in the same rows; open while a search looks for them.
function otherFold(view, items) {
  const fold = el('details', 'answer-item qa-section qa-learned qa-fold qa-other'), head = el('summary', '');
  fold.open = otherOpen || !!filters.query;
  fold.addEventListener('toggle', () => { if (!filters.query) otherOpen = fold.open; });
  head.append(el('b', '', t('pagesLearned.otherSaved')), pill(String(items.length)), icon('chevron'));
  fold.append(head, el('p', 'muted small qa-note', t('pagesLearned.otherLead')), ...items.flatMap(item => answerRow(view, item)));
  return fold;
}

const nothing = () => listOf([el('p', 'muted qa-empty', filters.query ? t('pagesActivityMore.nothingSearch') : filters.view === 'new' ? t('pagesActivityMore.answersComplete') : t('pagesActivityMore.learnAsApply'))]);
function detailsLine() {
  const line = el('p', 'muted small qa-in-details', `${t('pagesLearned.inDetails')} `), go = Object.assign(el('button', 'link', t('screenCommon.yourDetails')), {type: 'button'});
  go.addEventListener('click', () => document.querySelector('[data-profile-tab="details"]')?.click());
  line.append(go, '.');
  return line;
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
    tab = {...outlineTab('answers', [TEXT], node, draw, {onReset: () => { drafts.clear(); kinds.clear(); opened.clear(); editing.clear(); removed.clear(); },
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
