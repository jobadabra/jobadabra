// The drawer's one list of what a held or closed form still asks: each question once, numbered, with the control its kind needs (asked-items.js decides the kind).
// Why (A01, the 0.9.71 retest, via coordinator 27; owner, 19 Dec 2026: "Build it (Recommended)" on the render, and "Tick in the drawer" for agreements): an answer goes into the
// page as it is given, so a choice writes when picked, a text when Use is pressed, an agreement when the person ticks it here. Never a tick or an answer nobody gave.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton} from './action-row.js';
import {icon} from '../icons.js';
import {knockoutIcon} from './knockout-mark.js';
import {answerControl, exactPicks} from '../question-control.js';
import {savedLine} from './saved-line.js';
import {askedItems, spotOf} from '../asked-items.js';

const flat = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
const CONTROL = {choice: 'single', several: 'multi', text: 'text'};

// What one row says to the page: the options picked, exactly as the form names them, or the typed value.
const answerOf = ({item, value}) => (item.kind === 'several' ? {key: item.key, picks: exactPicks.of(value, item.options)}
  : item.consent ? {key: item.key, choose: String(value || '').trim(), options: item.options} : {value: String(value || '').trim()});   // an agreement drawn as options: the person's press of one of them (A163)

// One row's way of writing (`write(item, answer, last)`: askedList's inTurn): off while the page answers, then "Filled in the page", or on again when the page refused it. `last`: nothing else is left, so the run may go on.
function writer(row, write, isLast) {
  return async (answer, parts) => {
    if (row.busy || row.done) return;
    row.busy = true;
    parts.forEach(part => { part.disabled = true; });
    saysOnRow(row, el('span', 'muted small', t('pagesReadyTab.puttingIn')));
    const was = row.value, result = await write(row.item, answer, () => isLast(row));
    row.busy = false;
    if (result === 'words') { row.refuse?.(was, row.item.landed); return; }   // the list took its catch-all, and the words are not in the form
    if (result === 'refused' && row.refuse) { row.refuse(was); return; }
    if (result === 'refused' || result === 'failed') row.notPlaced?.(result, was);   // a pick the page did not take must not look in it (A112)
    saysOnRow(row, ...(result === 'refused' || result === 'failed' ? [el('span', 'small ss-ask-missed', t('pagesReadyReview.notTaken'))] : []));
    if (result !== 'done') { parts.forEach(part => { part.disabled = false; }); return; }
    row.placed?.(was);
    row.done = true;
    row.node.classList.add('is-used');
    row.node.querySelector('.ss-need-num').textContent = '✓';
    answered(row, shownOf(row));
  };
}

/** What the row itself says about the answer on its way in: waiting, or not taken (a toast is not said for the job whose drawer is open). Nothing: cleared. */
function saysOnRow(row, ...parts) {
  row.said?.remove();
  if (!parts.length) return;
  row.said = el('div', 'ss-ask-said');
  row.said.append(...parts);
  row.body.append(row.said);
}

/**
 * What only the page can take has one button, to the live preview at that field (owner, 23 Dec 2026, on the pictures, via coordinator 27: "Yes, build it (Recommended)").
 * Amber outline, so it reads as a button on its card; filled when it is the drawer's only item (`main`).
 */
function finishLive(item, showInPage, main = false) {
  const button = actionButton(t('pagesSession.finishLive'), main ? 'primary' : 'secondary', () => showInPage(item.label, item));
  button.classList.add(...(main ? [] : ['is-signal']), 'ss-need-open');
  button.prepend(icon('eye'));
  return button;
}

/** A consent the form asks as two options: one checkbox with its own words. Ticked, the form's agreeing option is picked; unticked, the question stays open. It never picks the other one. */
function agreesPart(row, send) {
  const {agrees, words, options} = row.item, box = Object.assign(el('input', ''), {type: 'checkbox', ariaLabel: words}), line = el('label', 'ss-agree');
  box.addEventListener('change', async () => {
    if (!box.checked) return;
    row.value = agrees;
    await send({key: row.item.key, choose: agrees, options}, [box]);
    if (!row.done) { box.checked = false; row.value = ''; }   // not taken: an unticked box must not go in with the drawer's other answers (list.answers)
  });
  row.input = box;
  line.append(box, el('span', '', words));
  return [line];
}

// An agreement: the person reads the page's whole text, then ticks. The tick carries that text, so a page that says something else by then refuses it; unticking here unticks the page.
// Why (owner, 19 Dec 2026, asked via AskUserQuestion: "Tick in the drawer"): the person's own tick is copied; nothing else ever ticks one. The box shows only what the page confirmed.
function tickPart(row, write, isLast) {
  const {agreement, shown} = row.item, box = Object.assign(el('input', ''), {type: 'checkbox', ariaLabel: shown}), words = el('span', '', agreement.text), line = el('label', 'ss-agree');
  box.addEventListener('change', async () => {
    const wanted = !!box.checked;
    box.disabled = true;
    row.busy = true;
    const result = await write(row.item, {tick: wanted, key: agreement.key, text: agreement.text}, () => wanted && isLast(row));
    box.disabled = false;
    row.busy = false;
    if (result !== 'done') { box.checked = !wanted; if (wanted && result === 'refused') row.refuse?.(''); return; }
    row.done = wanted;
    row.node.classList.toggle('is-used', wanted);
  });
  row.input = box;
  line.append(box, words);
  const links = (agreement.links || []).map(link => {
    const node = Object.assign(el('a', 'link', link.text), {href: '#', title: link.url});
    node.addEventListener('click', event => { event.preventDefault(); window.pilot.openExternal(link.url); });
    return node;
  });
  return [line, ...links];
}

// A list the page searches (extension/page/open-asks.js `search`) may hold more than it showed: its choices end in "Not in this list…", which opens a box for the person's own words under them. The form then
// takes what its list has for them (A243). This value only stands for that choice in the control: it is never an answer.
const UNLISTED = '\u0000not-listed';
function searchPart(row, send, typed, keep, own) {
  const {item} = row, given = String(typed[item.label] ?? item.suggested ?? ''), words = own.has(item.label) || !!given && !item.options.some(option => option.toLowerCase() === given.toLowerCase());
  let nodes = [];
  const draw = (value = '') => { const old = nodes; nodes = searchPart(row, send, {...typed, [item.label]: value}, keep, own); old[0].before(...nodes); for (const node of old) node.remove(); };
  const list = {options: [...item.options, UNLISTED], optionLabel: option => (option === UNLISTED ? t('pagesReadyTab.notListed') : option), unlisted: () => { own.add(item.label); draw(); row.input.focus(); }};
  if (!words) return nodes = answerPart(row, send, typed, keep, item, list);
  const again = answerControl({control: 'single', options: list.options}, UNLISTED, next => {
    if (next === UNLISTED || !next) return;
    own.delete(item.label); draw(next);
    keep?.(item, next, 'kept');
    if (send) send({value: next}, [row.input]);
  }, {ariaLabel: item.shown, optionLabel: list.optionLabel});
  again.classList.add('ss-ask-input', 'is-unlisted');
  return nodes = [again, ...answerPart(row, send, typed, keep, {...item, kind: 'text', type: ''})];
}

function answerPart(row, send, typed, keep, item = row.item, list = null) {
  const choice = item.kind === 'choice';
  row.value = String(typed[item.label] ?? (item.kind === 'several' ? exactPicks.value(item.options.filter(option => item.suggested.split(' && ').includes(option))) : item.suggested) ?? '');
  const parts = [];
  // The form's own long-text box and date picker get the app's paragraph box and date picker (owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)").
  const input = answerControl({control: item.kind === 'text' && ['textarea', 'date', 'number'].includes(item.type) ? item.type : item.kind === 'text' ? 'line' : CONTROL[item.kind], options: list?.options || item.options}, row.value, next => { if (next === UNLISTED) { list.unlisted(); return; } row.value = next; keep?.(row.item, next, 'kept'); if (choice && next && send) send({value: next}, parts); },
    {ariaLabel: item.shown, placeholder: t('pagesCommon.yourAnswer'), exact: item.kind === 'several', ...(list ? {optionLabel: list.optionLabel} : {})});
  if (item.kind === 'several') input.focus = () => input.querySelector('button').focus();   // a group of buttons takes no focus itself
  input.classList.add('ss-ask-input');
  row.input = input;
  parts.push(...(['INPUT', 'SELECT', 'TEXTAREA'].includes(input.tagName) ? [input] : [...input.querySelectorAll('button, input')]));
  if (!send || (choice && !row.value)) return [input];
  // A typed answer, and a suggested choice nobody has picked yet, wait for the person's Use.
  const use = actionButton(t('pagesStrategy.use'), 'secondary', () => {
    const answer = answerOf(row);
    if (!(answer.value || answer.picks?.length || answer.choose)) { input.focus(); return; }
    send(answer, [...parts, use]);
  });
  use.classList.add('is-signal');   // the amber outline, as "Finish in live preview": the quiet edge was invisible on the dark card (owner, 22 Dec 2026)
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && (input.tagName !== 'TEXTAREA' || input.dataset.line) && item.kind !== 'several') use.click(); });   // Enter in a paragraph box is a new line, on an option it picks it
  return [input, use];
}

/** What a row is answered with: its control, or "Finish in live preview" for what only the page can take or did not take once (`refused`); an agreement whose whole text is not known here is read and ticked on the page. */
function controls(row, {write, showInPage, typed, isLast, keep, inView = '', only = false, own}) {
  const {item} = row, here = row.refused === undefined && (item.kind === 'tick' ? write && item.agreement?.text : item.kind === 'several' ? !!write : item.kind !== 'page');
  if (here && item.kind === 'tick') return tickPart(row, write, isLast);
  if (here && item.search) return searchPart(row, write && writer(row, write, isLast), typed, keep, own);
  if (here) return item.agrees && write ? agreesPart(row, writer(row, write, isLast)) : answerPart(row, write && writer(row, write, isLast), typed, keep);
  row.onPage = true;
  if (!write || inView === spotOf(item)) return [];   // in view: the live preview stands at this very field, and Hide brings the button back
  row.input = finishLive(item, showInPage, only);
  return [row.input];
}
/** Whether an agreement's shown text begins with its own name: the row then says it once. */
const agreementWords = item => (item.kind === 'tick' ? item.agreement?.text : item.words) || '';
const namesItself = (item, write) => !!write && !!agreementWords(item) && flat(agreementWords(item)).startsWith(flat(item.label));
/** A row's name; none where its control says it. */
const rowHead = (item, write) => (namesItself(item, write) ? [] : [el('b', 'ss-need-title', item.unnamed ? t('pagesDynamicSessionReports.m350', {unnamed: item.unnamed, count: item.unnamed}) : item.shown)]);
/** A knockout question's mark, after its answer control (owner, 22 Dec 2026). */
const knockMark = item => (item.knockout ? [knockoutIcon()] : []);

/** What a given answer is shown as in its kept row: the value, the options picked, or nothing for an agreement (its text is the row's own). */
const shownOf = row => (row.item.kind === 'tick' ? '' : row.item.kind === 'several' ? answerOf(row).picks.join(', ') : String(row.value || '').trim());

// Two fields may share one label (askedItems marks both page-only): each row is its label and which of them it is, so neither is dropped (Codex review on #5091).
const rowIds = items => items.map((item, at) => JSON.stringify([item.label, items.slice(0, at).filter(other => other.label === item.label).length]));

/**
 * Why (A77, 21 Dec 2026, 0.9.81, met live): the page stops asking a question once it is answered, so the drawn-again list lost its row and the next one moved up under the pointer, where a second press answered
 * the wrong question in the employer's form. `memory` ({order, done, list}, one per open drawer, kept by pages/session-live.js asksBlock) keeps the rows in the order first shown: an answered one stays in its place as a
 * row with its answer and no control (renderKept; the one place to give it a way to change the answer), a question the page asks again is open again, a new one comes after those shown.
 */
function withMemory(items, memory) {
  memory.order ||= [];
  memory.done ||= new Map();
  for (const row of memory.list?.doneRows() || []) memory.done.set(row.id, row);
  // Why (Codex review on #5091): a report can drop a question before its write has answered; that very row (its buttons off) is moved into the new list, and its writer finishes it there.
  const flying = new Map((memory.list?.busyRows() || []).map(row => [row.id, row]));
  const asked = new Map(rowIds(items).map((id, at) => [id, items[at]])), merged = [];
  for (const id of memory.order) {
    if (flying.has(id)) { merged.push({id, item: flying.get(id).item, live: flying.get(id)}); asked.delete(id); }
    else if (asked.has(id)) { memory.done.delete(id); merged.push({id, item: asked.get(id)}); asked.delete(id); }
    else if (memory.done.has(id)) merged.push({id, item: memory.done.get(id).item, shown: memory.done.get(id).shown});
  }
  // A new question comes last, except the box for the words a list could not hold: it stands right under that list's row (27, 23 Dec 2026: "Add your words below" pointed at another question).
  for (const [id, item] of asked) {
    const list = merged.findIndex(each => each.item.landed?.details?.ok === false && flat(each.item.landed.details.label) === flat(item.label));
    merged.splice(list < 0 ? merged.length : list + 1, 0, {id, item});
  }
  memory.order = merged.map(each => each.id);
  return merged;
}

/** The option the form's own list took for the person's words, when it is not those words (A243, A244), and where the words are when it is only the list's catch-all; the box's own name on hover. null otherwise. */
function choseLine({landed}) {
  if (!landed?.chose) return null;
  const {details, pick, chose} = landed;
  const key = pick !== 'catch-all' ? 'choseOption' : !details ? 'choseOtherOnly' : details.ok ? 'choseOther' : details.label ? 'choseOtherAsked' : 'choseOtherLive';
  return Object.assign(el('span', 'small ss-ask-chose', t(`pagesReadyTab.${key}`, {option: chose})), {title: details?.label || ''});
}
/** An answered row: its name, then the answer and that the page has it, on one line, then the option the form took for it when that has other words. The knockout mark is for an open question only: the review before Send lists it again. */
function answered(row, shown) {
  row.node.classList.remove('is-knockout');
  const done = el('div', 'ss-ask-done'), chose = choseLine(row.item);
  done.append(...(shown ? [el('b', '', shown)] : []), chose || el('span', 'muted small ss-ask-used', t('pagesReadyTab.usedOne')));   // one or the other: "Filled in the page" beside words that are not in it is not true
  // An agreement's name is said here too: no box is left to carry its text (Codex review on #5091).
  const saved = savedLine(row.item.saved);
  row.body.replaceChildren(...rowHead(row.item, false), done, ...(saved ? [saved] : []));
}

/** A row that was answered here and is no longer asked by the page: its name, the answer given, "Filled in the page"; nothing to press. */
function renderKept(row, number, shown) {
  row.done = true;
  row.shown = shown;
  row.node.classList.add('is-used', 'is-kept');
  // No box here to carry an agreement's text, so its name is always said (Codex review on #5091).
  answered(row, shown);
  row.node.append(el('span', 'ss-need-num', '✓'), row.body);
}

// Why (Codex and Claude review on #5006; Codex review on #5091): two answers given quickly were each written while the other was still open, so neither was the last one and the run never went on. One write at a
// time, on one chain per drawer (`turns` is its memory, so a redrawn list queues behind the one before), and whether it is the last is asked when its turn comes.
function writeInTurn(write, turns) {
  return write && ((item, answer, last) => (turns.turn = (turns.turn || Promise.resolve()).then(() => write(item, answer, {last: last()})).catch(() => 'failed')));
}

// A text stays in its box to be tried again. A pick the page refused goes back to unchosen, as the page has it; after any other failure it stays, with Use to send it again (A112).
function draftHooks(row, line, parts) {
  row.placed = was => parts.keep?.(row.item, null, 'placed', was);
  if (row.item.kind !== 'choice' && row.item.kind !== 'several') return;
  row.notPlaced = (result, was) => {
    if (result === 'refused') parts.keep?.(row.item, null, 'refused', was);
    line.replaceChildren(...controls(row, {...parts, typed: {[row.item.label]: result === 'refused' ? '' : was}}), ...knockMark(row.item));
  };
}

/** The one line of help a row needs: an agreement that is ticked later, or a question that takes several answers. */
function rowNote(row, line, write) {
  if (row.item.note) line.before(el('span', 'muted small', row.item.note));
  if (row.landed) line.before(choseLine(row));
  else if (row.refused !== undefined) line.before(el('span', 'muted small', row.refused ? t('pagesSession.notTakenValue', {value: row.refused}) : t('pagesReadyReview.notTaken')));
  if (row.item.kind === 'page' && !write) row.body.append(el('span', 'muted small', t('pagesSession.finishLiveLater')));
  if (row.item.kind === 'tick' && !write) row.body.append(el('span', 'muted small', t('pagesPipeline.tickLater')));
  if (row.item.waitsFor) line.before(el('span', 'muted small', t('pagesReadyTab.chooseFirst', {field: row.item.waitsFor})));
  if (row.item.kind === 'several' && write && row.refused === undefined) line.before(el('span', 'muted small', t('pagesReadyTab.pickAll')));
}

/** The cover letter the form did not keep, as one item of the list (letter-open.js letterDropped); its name is the one openNames counts it by. */
const letterItem = () => ({label: LETTER, place: {letter: true}, shown: t('pagesDetails.coverLetter'), kind: 'page', options: [], suggested: '', note: t('pagesSession.letterNotKept')});
export const LETTER = 'setup:cover-letter';

/** The answers the page refused in this drawer, by question ({label: {was: what was sent, landed: the catch-all its list took instead}}); one it no longer asks is forgotten. A second try in the same box is not offered: the live preview is the one way on (owner, 23 Dec 2026). */
function refusedOf(memory, items) {
  const refused = (memory || {}).refused || new Map(), asked = new Set(items.map(item => item.label));
  for (const label of [...refused.keys()]) if (!asked.has(label)) refused.delete(label);
  if (memory) memory.refused = refused;
  return refused;
}

const blankRow = (id, item) => ({id, item, value: '', done: false, node: el('li', `ss-need is-${item.kind}${item.knockout ? ' is-knockout' : ''}`), body: el('div', 'ss-need-body')});
/** One open question as a row: its name, its control or its way to the live preview, and its note. `how`: askedList's own options, with `inTurn` (one write at a time) and `refused` (refusedOf). */
function openRow(row, number, {write, inTurn, namesOnly, pageOnly, showInPage, typed, isLast, keep, inView, only, refused, onRefused, own}) {
  const {item} = row, line = el('div', 'ss-ask-line'), takes = pageOnly ? () => {} : inTurn;
  if (refused.has(item.label)) ({was: row.refused, landed: row.landed} = refused.get(item.label));
  if (onRefused) row.refuse = (was, landed) => { refused.set(item.label, {was, landed}); keep?.(item, null, 'refused', was); onRefused(); };
  if (!namesOnly) line.append(...controls(row, {write: takes, showInPage, typed, isLast, keep, inView, only, own}));
  line.append(...knockMark(item));
  draftHooks(row, line, {write: inTurn, showInPage, isLast, keep, own});
  row.body.append(...rowHead(item, write && !namesOnly && row.refused === undefined), line);
  if (!namesOnly) rowNote(row, line, takes);
  row.node.append(el('span', 'ss-need-num', String(number)), row.body);
}

/**
 * `letter`: the form did not keep the cover letter. `pageOnly`: an open page that takes no answer from here: each question has the way to its field. `inView`: the question the live preview stands at. `onRefused()`: the page refused an answer; the list is to be drawn again.
 * `state`: the form's report. `write(item, {value} | {key, picks} | {tick, key, text}, {last})` -> 'done' | 'gone' | 'refused' (the page's own no) | 'failed': puts one answer, or the person's tick of exactly that text, into the held page; null on a closed form, whose answers go
 * in with Fill it again. `namesOnly`: an open page that takes no answer from here: the questions are lines to read, with no box (Codex review on #5006). `showInPage(label)`: opens the page at a field only it can take. `keep(item, value|null, why)`: the draft of what they pick or type (A112). `typed`: {label: text} kept from an earlier drawing.
 * -> the list, or null when nothing is asked. `.answers()`: [{question, value, input}] of the rows not written yet, with {key, picks} for the options of a several-choice question (its `value` is only what a redraw needs, never an answer to write or save); `.next()`: the first row still open, one answered here before one only the page takes, {question, kind, input, onPage: only the page can take it} or null; `.used()`: whether one is being or was written; `.left()`: how many rows are still open.
 */
export function askedList(state, {write = null, namesOnly = false, pageOnly = false, showInPage = () => {}, typed = {}, memory = null, keep = null, letter = false, inView = '', onRefused = null} = {}) {
  const shownItems = [...askedItems(state), ...(letter ? [letterItem()] : [])].map(item => (pageOnly ? {...item, kind: 'page'} : item)), refused = refusedOf(memory, shownItems), merged = memory ? withMemory(shownItems, memory) : shownItems.map(item => ({item}));
  if (!shownItems.length && !merged.some(each => each.shown !== undefined || each.live)) return null;
  const only = merged.length === 1, rows = [], isLast = row => (memory?.list?.rows || rows).every(other => other === row || other.done), list = el('ol', 'ss-asked');
  const how = {write, inTurn: writeInTurn(write, memory || {}), namesOnly, pageOnly, showInPage, typed, isLast, keep, inView, only, refused, onRefused, own: memory ? memory.own ||= new Set() : new Set()};   // own: the questions whose "Not in this list…" is open, kept over a redraw
  for (const {id, item, shown, live} of merged) {
    if (live) { rows.push(live); list.append(live.node); continue; }
    const row = blankRow(id, item), at = rows.length + 1;
    if (shown !== undefined) renderKept(row, at, shown); else openRow(row, at, how);
    rows.push(row);
    list.append(row.node);
  }
  list.answers = () => rows.filter(row => !row.done && !row.onPage && row.input && CONTROL[row.item.kind]).map(row => ({question: row.item.label, ...(row.item.whole ? {whole: row.item.whole} : {}), value: String(row.value || '').trim(), ...(row.item.kind === 'several' || row.item.consent ? answerOf(row) : {}), input: row.input}));
  list.next = () => { const open = rows.filter(one => !one.done), row = open.find(one => !one.onPage && one.item.kind !== 'page') || open[0]; return row ? {question: row.item.label, kind: row.item.kind, input: row.input, onPage: !!row.onPage} : null; };
  list.used = () => rows.some(row => row.done || row.busy);   // also while one is being written: the run goes on, and the drawer is drawn again, before that write has answered
  list.rows = rows;   // isLast reads the list on screen: a row moved here by a redraw asks it, not the list it left
  list.busyRows = () => rows.filter(row => row.busy && !row.done);
  list.doneRows = () => rows.filter(row => row.done).map(row => ({id: row.id, item: row.item, shown: row.shown ?? shownOf(row)}));
  list.showSaved = item => { const row = rows.find(each => each.item === item && each.done); if (row) answered(row, row.shown ?? shownOf(row)); };   // where the answer was kept is known a moment later
  if (memory) memory.list = list;
  list.pageLeft = () => rows.some(row => !row.done && row.onPage);   // something is finished in the live preview: the band then does not say "here"
  list.left = () => rows.filter(row => !row.done).length;
  return list;
}
