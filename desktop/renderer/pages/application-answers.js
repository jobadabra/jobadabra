// Profile → About you: the answers page's part (was the tab What we learned; one tab with Your details since 23 Dec 2026, owner: "Yes, build it (Recommended)"; earlier specs
// docs/superpowers/specs/2026-10-28-what-we-learned-design.md, docs/superpowers/plans/2026-12-23-what-we-learned.md). It hands its lines to the one list (pages/known-about-you.js showLearned):
// the questions to check are What we learned's drawer list itself (pages/jobs-questions.js questionsNow().learned: one count everywhere), each opening the drawer at it; the answered lines
// open in place (the answer control of its kind, "Answer as" under Advanced options). Site rules stay in Form knowledge, used by fills, and the page's own intro is not shown here.
// Never the not-answered mark on screen (renderer/answers-model.js). Same on every store: block edits through pages/outline-tab.js, saved by the Profile page's one save bar.
// Guarded by test/unit/renderer/answers-layout.test.js and test/unit/renderer/known-about-you.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {chip as tag, el} from '../components.js';
import {changeFor, kindChange, lineFor, sections, shown} from '../answers-model.js';
import {profileBar} from './profile-save-bar.js';
import {outlineTab} from './outline-tab.js';
import {isStyle} from './letter-style.js';
import {isFileQuestion, keyOf} from '../question-filter.js';
import {questionsNow} from './jobs-questions.js';
import {drawKnown, filters, showLearned} from './known-about-you.js';
import {fromDetailsLine} from '../answered-from-details.js';
import {appendDesktopAiOffer, readConnection} from './desktop-ai.js';
import {mountDesktopAiChanges} from './desktop-ai-changes.js';
import {formatFor, markFor, markOf} from '../question-kind.js';
import {answerControl, kindPicker} from '../question-control.js';
import {input, labelled, select} from './form-controls.js';
import {SHOWN, evidenceFor, shortDay} from '../learning-evidence.js';
import {answersData} from '../feedback-data.js';

const TEXT = 'answers';
const opened = new Set();   // rows shown open (answer ids, review keys)
const drafts = new Map();   // answer id → the value typed; new questions under `new-<n>`: {section, question, value}
let added = 0, tab = null, keptFormats = {}, lastView = null;
document.addEventListener?.('questions-read', () => lastView?.redraw());
const kinds = new Map();   // answer id → the kind the person picked ("Answer as"), written with the question

const valueOf = item => drafts.get(item.id) ?? item.value;
let evidence = new Map();   // learning question key -> the Form fills that taught it (renderer/learning-evidence.js), read once per load

// Why (PR B2b, owner 28 Oct 2026: "Acme · 26 Oct", each opens that Form fill): the fills that taught an answer, `most` of them, then +N with their names. null: none known.
function evidenceChips(question, most) {
  const fills = evidence.get(keyOf(question)) || [];
  if (!fills.length) return null;
  const box = el('div', 'chip-row qa-evidence');
  box.append(...fills.slice(0, most).map(fill => {
    const go = Object.assign(el('button', 'chip-button', [fill.company, shortDay(fill.day)].filter(Boolean).join(' · ')), {type: 'button', title: t('pagesActivityMore.formFillReports')});
    go.addEventListener('click', event => { event.stopPropagation(); import('./form-fill-link.js').then(link => link.showFormFill(fill.id)); });   // Why (B2b, 28 Oct 2026): Reports binds the window when loaded; read on press, like openDrawer
    return go;
  }));
  if (fills.length > most) box.append(tag(`+${fills.length - most}`, {title: fills.slice(most).map(fill => fill.company).join(', ')}));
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

// The editor under an open line: the answer's control, then "Answer as" folded under Advanced options (the kind is read from forms or the AI; the picker only corrects it).
function editor(view, item) {
  const edit = el('div', 'qa-edit'), advanced = el('details', 'plain qa-advanced'), taught = evidenceChips(item.question, SHOWN);
  edit.append(labelled(t('pagesCommon.yourAnswer'), answerField(view, item, item.hint ? `e.g. ${shown(item.hint)}` : t('pagesCommon.yourAnswer'))));
  advanced.append(el('summary', 'link', t('pagesStatus.advanced')), labelled(t('pagesStatus.answerAs'), kindField(view, item)), el('p', 'muted small', t('pagesStatus.emptyStays')));
  edit.append(...(taught ? [taught] : []), advanced);
  return edit;
}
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
// An answered line of the page. A guess is confirmed in one press (a save writes it without its mark: renderer/answers-model.js changeFor), like every edit through the save bar.
function answerRow(view, item, heading) {
  const confirming = item.guess && !drafts.has(item.id), open = opened.has(item.id);
  const toggle = () => { if (!opened.delete(item.id)) opened.add(item.id); view.redraw(); };
  const confirm = () => { drafts.set(item.id, item.value); view.change(TEXT, changeFor(item, item.value, markFor(formatOf(item)))); view.redraw(); };
  return {heading, label: titleOf(item.question), value: shown(valueOf(item)), under: [item.asked ? t('pagesDynamicSetup.m64', {"asked": item.asked}) : shown(item.hint), cutNote(item.question)].filter(Boolean).join(' · '),
    state: confirming ? 'guess' : 'confirmed', source: evidenceChips(item.question, 1), action: t(confirming ? 'screenAboutYou.confirm' : 'screenCommon.edit'), run: confirming && !open ? confirm : toggle,
    ...(open ? {open: () => editor(view, item)} : confirming ? {edit: toggle} : {})};
}
// A question of What we learned's drawer list: two answers to choose from, an answer a form taught to check, or none yet; its button opens the drawer at it.
function questionRow(q, headings) {
  const kind = q.details?.kind, value = kind === 'conflict' ? q.format?.options?.join(' / ') || q.value : q.proposal || q.value || '';
  return {key: q.key, heading: headings.get(keyOf(q.question)) || '', label: titleOf(q.question), value: shown(value), under: [q.company && t('screenAboutYou.askedBy', {company: q.company}), cutNote(q.question)].filter(Boolean).join(' · '),
    state: 'check', source: evidenceChips(q.question, 1), action: t(kind === 'conflict' ? 'screenAboutYou.choose' : value ? 'pagesCommon.check' : 'screenAboutYou.answer'), run: () => openDrawer(q.key)};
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

// The page's own words about itself (the paragraphs at its top, before any section, its title aside) are for who reads it in Notion: not shown here (owner's screen, 23 Dec 2026).
// Only paragraphs: an answer line up there stays an answer. A page with no section is all answers.
function introOf(items) {
  const from = items[0]?.type === 'heading_1' ? 1 : 0, end = items.findIndex((item, at) => at >= from && /^heading_/.test(item.type));
  return new Set(end < 0 ? [] : items.slice(from, end).filter(item => item.type === 'paragraph').map(item => item.id));
}

function draw(view, into) {
  const all = sections(view.items[TEXT] || []).filter(section => !isStyle(section.title));   // the letter style is the Cover letter tab's (letter-style.js)
  const intro = introOf(view.items[TEXT] || []), list = all.map(section => ({...section, items: section.items.filter(item => !intro.has(item.id))})).filter(section => section.items.length);
  lastView = view;
  const learned = questionsNow().learned, fromDetails = questionsNow().fromDetails || 0;
  // Why (28 Oct 2026, spec AC2): a line the AI judged a Your details fact, one job's or consent (questionsNow().notLearned, lib/question-lists.js) is no learning: not listed.
  const notLearned = new Set((questionsNow().notLearned || []).map(keyOf));
  // Why (PR B2; the CV file: owner's screen, 23 Dec 2026): not listed are the CV file (uploaded from the Profile, never an answer) and a line no one checked yet (new, two answers): it is a line to check, from the drawer's list.
  const isListed = item => item.kind !== 'note' && !isFileQuestion(item.question) && !['new', 'conflict'].includes(item.state) && !notLearned.has(keyOf(item.question)) && ((valueOf(item) && !missing(item)) || opened.has(item.id));
  const headings = new Map(list.flatMap(section => section.items.map(item => [keyOf(item.question), section.title])));
  for (const key of [...drafts.keys()].filter(k => String(k).startsWith('new-'))) into.append(newQuestion(view, key, list));
  const under = document.getElementById('known-notes') || into;   // what is not a line of the list sits under it
  if (under !== into) under.replaceChildren();
  if (learned.length) appendDesktopAiOffer(under);   // the Claude or ChatGPT desktop app can answer them; below the list (owner, 23 Dec 2026) (pages/desktop-ai.js)
  mountDesktopAiChanges(under, true, () => { tab?.load(); });   // the desktop AI's change list (pages/desktop-ai-changes.js)
  if (fromDetails) under.append(el('p', 'muted small qa-from-details', t('pagesDynamicSetup.m65', {"fromDetailsLine": fromDetailsLine(fromDetails)})));
  const notes = list.flatMap(section => section.items.filter(item => item.kind === 'note'));
  if (notes.length) under.append(noteFold(notes));
  showLearned([...learned.map(q => questionRow(q, headings)), ...list.flatMap(section => section.items.filter(isListed).map(item => answerRow(view, item, section.title)))]);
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
export function searchAnswers(query = '', view = null) { filters.query = String(query || ''); wanted = {new: 'check'}[view] || view || 'all'; }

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
      bar: profileBar(), tab: 'details', label: t('screenAboutYou.tab')}), node};
  }
  const named = wanted;
  // Why (2026-10-27, owner; views All / New / Confirmed since 28 Oct 2026; 22 Dec 2026, A210: after a quit too): refreshing data keeps the selected view; an explicit jump can change it.
  if (named) { filters.view = named; drawKnown(); }
  readConnection().catch(() => {});   // the banner and the Changes strip show the AI's state (pages/desktop-ai-connect.js)
  readEvidence().catch(() => {});   // the chips come when the fills are read (a Notion store takes a few seconds)
  await tab.load();
  if (named) { setTimeout(() => { if (wanted === named) wanted = null; }, 2000); document.getElementById('setting-answers')?.scrollIntoView?.({block: 'start'}); }   // later loads of the same jump keep it
}
