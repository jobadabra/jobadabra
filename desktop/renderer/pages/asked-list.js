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
import {askedItems} from '../asked-items.js';

const flat = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
const CONTROL = {choice: 'single', several: 'multi', text: 'text'};

// What one row says to the page: the options picked, exactly as the form names them, or the typed value.
const answerOf = ({item, value}) => (item.kind === 'several' ? {key: item.key, picks: exactPicks.of(value, item.options)}
  : item.consent ? {key: item.key, choose: String(value || '').trim(), options: item.options} : {value: String(value || '').trim()});   // an agreement drawn as options: the person's press of one of them (A163)

// One row's way of writing (`write(item, answer, last)`: askedList's inTurn): off while the page answers, then "Filled in the page", or on again when the page refused it. `last`: nothing else is left, so the run may go on.
function writer(row, write, isLast, showInPage) {
  return async (answer, parts) => {
    if (row.busy || row.done) return;
    row.busy = true;
    parts.forEach(part => { part.disabled = true; });
    saysOnRow(row, el('span', 'muted small', t('pagesReadyTab.puttingIn')));
    const was = row.value, result = await write(row.item, answer, () => isLast(row));
    row.busy = false;
    if (result === 'refused' || result === 'failed') row.notPlaced?.(result, was);   // a pick the page did not take must not look in it (A112)
    saysOnRow(row, ...(result === 'refused' || result === 'failed' ? [el('span', 'small ss-ask-missed', t('pagesReadyReview.notTaken')), openInForm(row.item, showInPage)] : []));
    if (result !== 'done') { parts.forEach(part => { part.disabled = false; }); return; }
    row.placed?.(was);
    row.done = true;
    row.node.classList.add('is-used');
    row.node.querySelector('.ss-need-num').textContent = '✓';
    answered(row, shownOf(row));
  };
}

/** What the row itself says about the answer on its way in: waiting, or not taken with the way into the form (a toast is not said for the job whose drawer is open). Nothing: cleared. */
function saysOnRow(row, ...parts) {
  row.said?.remove();
  if (!parts.length) return;
  row.said = el('div', 'ss-ask-said');
  row.said.append(...parts);
  row.body.append(row.said);
}

// Amber outline and an icon, so it reads as a button on its card; the footer keeps the one filled button (owner, 22 Dec 2026).
function openInForm(item, showInPage) {
  const button = actionButton(t('pagesSession.openInForm'), 'secondary', () => showInPage(item.label));
  button.classList.add('is-signal', 'ss-need-open');
  button.prepend(icon('external'));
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
    if (result !== 'done') { box.checked = !wanted; return; }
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

function answerPart(row, send, typed, keep) {
  const {item} = row, choice = item.kind === 'choice';
  row.value = String(typed[item.label] ?? (item.kind === 'several' ? exactPicks.value(item.options.filter(option => item.suggested.split(' && ').includes(option))) : item.suggested) ?? '');
  const parts = [];
  // The form's own long-text box and date picker get the app's paragraph box and date picker (owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)").
  const input = answerControl({control: item.kind === 'text' && ['textarea', 'date', 'number'].includes(item.type) ? item.type : item.kind === 'text' ? 'line' : CONTROL[item.kind], options: item.options}, row.value, next => { row.value = next; keep?.(row.item, next, 'kept'); if (choice && next && send) send({value: next}, parts); },
    {ariaLabel: item.shown, placeholder: t('pagesCommon.yourAnswer'), exact: item.kind === 'several'});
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
  use.classList.add('is-signal');   // the amber outline, as "Open in form": the quiet edge was invisible on the dark card (owner, 22 Dec 2026)
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && (input.tagName !== 'TEXTAREA' || input.dataset.line) && item.kind !== 'several') use.click(); });   // Enter in a paragraph box is a new line, on an option it picks it
  return [input, use];
}

/** What a row is answered with: its control, or "Open in form" for what only the page can take; an agreement whose whole text is not known here is read and ticked on the page. */
function controls(row, {write, showInPage, typed, isLast, keep}) {
  const {item} = row, here = item.kind === 'tick' ? write && item.agreement?.text : item.kind === 'several' ? !!write : item.kind !== 'page';
  if (here && item.kind === 'tick') return tickPart(row, write, isLast);
  if (here) return item.agrees && write ? agreesPart(row, writer(row, write, isLast, showInPage)) : answerPart(row, write && writer(row, write, isLast, showInPage), typed, keep);
  if (!write) return [];
  row.input = openInForm(item, showInPage);
  row.onPage = true;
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
  for (const [id, item] of asked) merged.push({id, item});
  memory.order = merged.map(each => each.id);
  return merged;
}

/** An answered row: its name, then the answer and that the page has it, on one line. The knockout mark is for an open question only: the review before Send lists it again. */
function answered(row, shown) {
  row.node.classList.remove('is-knockout');
  const done = el('div', 'ss-ask-done');
  done.append(...(shown ? [el('b', '', shown)] : []), el('span', 'muted small ss-ask-used', t('pagesReadyTab.usedOne')));
  // An agreement's name is said here too: no box is left to carry its text (Codex review on #5091).
  row.body.replaceChildren(...rowHead(row.item, false), done);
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
  if (row.item.kind === 'tick' && !write) row.body.append(el('span', 'muted small', t('pagesPipeline.tickLater')));
  if (row.item.waitsFor) line.before(el('span', 'muted small', t('pagesReadyTab.chooseFirst', {field: row.item.waitsFor})));
  if (row.item.kind === 'several' && write) line.before(el('span', 'muted small', t('pagesReadyTab.pickAll')));
}

/**
 * `state`: the form's report. `write(item, {value} | {key, picks} | {tick, key, text}, {last})` -> 'done' | 'gone' | 'refused' (the page's own no) | 'failed': puts one answer, or the person's tick of exactly that text, into the held page; null on a closed form, whose answers go
 * in with Fill it again. `namesOnly`: an open page that takes no answer from here: the questions are lines to read, with no box (Codex review on #5006). `showInPage(label)`: opens the page at a field only it can take. `keep(item, value|null, why)`: the draft of what they pick or type (A112). `typed`: {label: text} kept from an earlier drawing.
 * -> the list, or null when nothing is asked. `.answers()`: [{question, value, input}] of the rows not written yet, with {key, picks} for the options of a several-choice question (its `value` is only what a redraw needs, never an answer to write or save); `.next()`: the first row still open, one answered here before one only the page takes, {question, kind, input, onPage: only the page can take it} or null; `.used()`: whether one is being or was written; `.left()`: how many rows are still open.
 */
export function askedList(state, {write = null, namesOnly = false, showInPage = () => {}, typed = {}, memory = null, keep = null} = {}) {
  const shownItems = askedItems(state), merged = memory ? withMemory(shownItems, memory) : shownItems.map(item => ({item}));
  if (!shownItems.length && !merged.some(each => each.shown !== undefined || each.live)) return null;
  const rows = [], isLast = row => (memory?.list?.rows || rows).every(other => other === row || other.done), list = el('ol', 'ss-asked');
  const inTurn = writeInTurn(write, memory || {});
  for (const {id, item, shown, live} of merged) {
    if (live) { rows.push(live); list.append(live.node); continue; }
    const row = {id, item, value: '', done: false, node: el('li', `ss-need is-${item.kind}${item.knockout ? ' is-knockout' : ''}`), body: el('div', 'ss-need-body')};
    if (shown !== undefined) { renderKept(row, rows.length + 1, shown); rows.push(row); list.append(row.node); continue; }
    const line = el('div', 'ss-ask-line');
    if (!namesOnly) line.append(...controls(row, {write: inTurn, showInPage, typed, isLast, keep}));
    line.append(...knockMark(item));
    draftHooks(row, line, {write: inTurn, showInPage, isLast, keep});
    row.body.append(...rowHead(item, write && !namesOnly), line);
    if (!namesOnly) rowNote(row, line, write);
    row.node.append(el('span', 'ss-need-num', String(rows.length + 1)), row.body);
    rows.push(row);
    list.append(row.node);
  }
  list.answers = () => rows.filter(row => !row.done && row.input && CONTROL[row.item.kind]).map(row => ({question: row.item.label, value: String(row.value || '').trim(), ...(row.item.kind === 'several' || row.item.consent ? answerOf(row) : {}), input: row.input}));
  list.next = () => { const open = rows.filter(one => !one.done), row = open.find(one => !one.onPage && one.item.kind !== 'page') || open[0]; return row ? {question: row.item.label, kind: row.item.kind, input: row.input, onPage: !!row.onPage} : null; };
  list.used = () => rows.some(row => row.done || row.busy);   // also while one is being written: the run goes on, and the drawer is drawn again, before that write has answered
  list.rows = rows;   // isLast reads the list on screen: a row moved here by a redraw asks it, not the list it left
  list.busyRows = () => rows.filter(row => row.busy && !row.done);
  list.doneRows = () => rows.filter(row => row.done).map(row => ({id: row.id, item: row.item, shown: row.shown ?? shownOf(row)}));
  if (memory) memory.list = list;
  list.left = () => rows.filter(row => !row.done).length;
  return list;
}
