// The review of a form in Ready to send, in its drawer: every question with the answer that stands in the form, the ones that can reject the person first, each corrected in place; Send sends exactly
// these. Approved on the pictures (owner, 21 Dec 2026: "there should be a review of the session. See all the form fields (answers)"; "Build it (Recommended)"; "Open answers first (Recommended)").
// Invariants: a value is the page's own, read just now (lib/review-answers.js), or says it is a saved one; one it cannot read is said, never guessed; a correction being typed survives a redraw and a
// new read; nothing here sends. Guard: test/unit/renderer/ready-review.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {date} from '../../i18n/format.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {keyOf} from '../question-filter.js';
import {answerControl} from '../question-control.js';
import {oncePerDocument, reviewGroups} from '../review-rows.js';
import {actionButton} from './action-row.js';
import {fileLink, openable} from './form-file.js';
import {keepRead, lastRead, marksOf} from './read-answers.js';

const w = (key, values) => t(`pagesReadyReview.${key}`, values);
/** A document by what it is, whatever the page calls its button; any other question by its own words. */
const titleOf = row => ({cv: w('cv'), letter: w('letter')}[row.doc] || row.label);
const nameOf = row => `${row.id}\n${row.label}`;
/** Pure: the words of a row's answer. A date is written out, a tick said in words; everything else is the form's own text. */
export function answerWords(row) {
  if (!row.readable) return w('unread');
  if (row.kind === 'tick') return w(row.value ? 'ticked' : 'unticked');
  if (!row.value) return w('empty');
  return row.kind === 'date' && /^\d{4}-\d\d-\d\d$/.test(row.value) ? date(`${row.value}T12:00:00`, {dateStyle: 'long'}) : row.value;
}

/** The control a correction is typed or picked in. */
function editor(row, value, onChange) {
  const ariaLabel = row.label;
  if (row.kind === 'date') { const node = el('input', ''); node.type = 'date'; if (row.type) node.type = row.type; Object.assign(node, {value, ariaLabel}); node.addEventListener('input', () => onChange(node.value)); return node; }
  if (row.kind === 'tick') return answerControl({control: 'single', options: [w('ticked'), w('unticked')]}, w(value ? 'ticked' : 'unticked'), next => onChange(next === w('ticked') ? 'on' : ''), {ariaLabel, exact: true});
  // Why (A144, 22 Dec 2026, live): a 300-character answer sat in a one-line box and only its end showed. A text answer too long for one line is edited in the multi-line box a long answer gets.
  const control = {choice: 'single', long: 'textarea', number: 'number'}[row.kind] || (row.kind === 'text' && String(value ?? row.value ?? '').length > 80 ? 'textarea' : 'text');
  return answerControl({control, options: row.options || []}, value, onChange, {ariaLabel, exact: row.kind === 'choice'});
}

/**
 * `session`: its id; `knockouts()`: the form report's labels that can reject; `unread()`: those the AI wrote and nobody read yet; `on`: {showLive(), toast(title, text, tone), changed(): the read's result is in (the drawer's title and Send follow), needsYou(): the form went to Needs you}.
 * -> {root, read(), follow(report): read again when the form's report changed, rows(): what is shown now (null before a read), state: 'reading' | 'silent' | 'closed' | 'read', count, open: the required questions left, markChanged(labels), regroup(): drawn again when the report marks other questions}.
 */
export function readyReview({session, knockouts = () => [], unread = () => [], waits = () => true, on}) {
  const root = el('div', 'rv'), drafts = new Map();   // drafts: a row's name -> what is being typed there
  const review = {root, state: 'reading', count: 0, left: [], busy: 0, read, follow, rows: () => (review.state === 'read' ? data.rows : null), 
    regroup() { if (stale) read(); else if (review.state === 'read' && marks !== marksNow()) draw(); },   // the form's report came, or changed, after the read
    markChanged(labels) { refused = new Set(labels.map(keyOf)); draw(); }};
  let data = {rows: [], saved: [], savedAt: null}, refused = new Set(), turn = 0, marks = '';
  let files = [];   // the names of the files in the form that can be opened (form-file.js)
  // `told`: the answers as the person last read them (read-answers.js), until a read has landed after the form's report changed; at first what they read before the app restarted. `differs`: each question that is
  // not as they read it, with the mark it had then. `stale`: the form is being filled again, so what stands here is no longer its page.
  let followed = '', told = lastRead(session), differs = new Map(), stale = false;
  const own = new Set();   // the questions the person answered here since the last read
  const readNow = () => new Map([...marksOf(data.rows)].map(([key, {mark}]) => [key, differs.has(key) ? differs.get(key).mark : mark]));
  const isChanged = row => refused.has(keyOf(row.label)) || [...differs.values()].some(each => each.label === row.label);
  /** The person set this answer themself: nothing to tell them about it. */
  function ownAnswer({label}) {
    refused.delete(keyOf(label));
    for (const [key, each] of marksOf(data.rows)) if (each.label === label) { differs.delete(key); own.add(key); }
  }
  /** After a read: what is not as the person read it. An answer that is again the one they read loses its mark, a reopened form's too. */
  function compare() {
    const now = marksOf(data.rows), before = differs;
    differs = new Map();
    for (const [key, {label, mark}] of now) {
      const read = before.has(key) ? before.get(key).mark : told && !own.has(key) ? told.get(key) : mark;
      if (read !== mark) differs.set(key, {label, mark: read});
    }
    told = null;
    own.clear();
    keepRead(session, new Map([...now].map(([key, {mark}]) => [key, mark])));   // shown with its mark, so read: the next opening starts from here
  }
  const marksNow = () => JSON.stringify([knockouts(), unread()]);

  async function read() {
    // Why (A293, 24 Dec 2026): a form that is filled again is empty at first; reading it then would make each answer put back look like a change. It is read once it waits for the person again (regroup).
    if (!waits()) { if (review.state === 'read') told ||= readNow(); stale = true; review.state = 'reading'; turn += 1; draw(); return; }
    stale = false;
    const mine = turn += 1, first = review.state !== 'read';
    if (first) { review.state = 'reading'; draw(); }
    const [result, names] = await Promise.all([Promise.resolve(window.pilot.reviewRead(session)).catch(() => null), openable(session)]);
    if (mine !== turn) return;   // a newer read is under way
    review.state = !result?.ok ? 'silent' : result.closed ? 'closed' : 'read';
    if (result?.ok) { data = result; files = names; }
    review.count = oncePerDocument(data.rows).length + (data.saved || []).length;
    review.left = result?.open || [];
    if (review.state === 'read') compare();   // here, not after one read: a newer read may overtake the one the report asked for
    draw(); on.changed();
  }
  /**
   * The form's own report came (lib/review.js): when it counts other fields filled or empty than before, the page is read again.
   * Why (A142, 0.9.87, seen live): the list was read once, so a question filled in the page a moment later stayed open here for over a minute.
   * What changed by itself is marked: Send never carries an answer the person was not told about.
   */
  async function follow(report) {
    const labels = list => (list || []).map(one => one?.label ?? one), key = JSON.stringify([report.left, labels(report.filled), labels(report.optional), labels(report.pending), labels(report.missing), labels(report.manual)]);
    if (key === followed || review.busy) return;   // a correction on its way reads the page again itself
    followed = key;
    if (review.state === 'read') told ||= readNow();
    await read();
    if (review.state === 'silent') followed = '';   // the next report asks again
  }
  async function correct(row, value, lock) {
    lock(true); hold(1);
    try {
      const result = await Promise.resolve(window.pilot.reviewSet(session, {id: row.id, label: row.label, value})).catch(() => null);
      lock(false);
      if (!result?.ok) { on.toast(w('notTaken'), w('notTakenHint'), 'warn'); return; }   // what they typed stays in its box
      drafts.delete(nameOf(row));
      ownAnswer(row);
      await after(result);
    } finally { hold(-1); }
  }
  // Why (21 Dec 2026, Codex on #5083): Send waits while a correction or a file is still on its way to the page and until the list is read again, so it never sends the old answer.
  function hold(by) { review.busy += by; on.changed(); }
  async function pickFile(row) {
    hold(1);
    try {
      const result = await Promise.resolve(window.pilot.reviewFile(session, {id: row.id, label: row.label})).catch(() => null);
      if (result?.why === 'cancelled') return;
      if (!result?.ok) { on.toast(w('notTaken'), w('notTakenHint'), 'warn'); return; }
      ownAnswer(row);
      await after(result);
    } finally { hold(-1); }
  }
  async function after(result) {
    await read();
    if (result.needsYou) { on.toast(w('nowNeedsYou'), w('nowNeedsYouHint', {questions: result.open.join(' · ')}), 'warn'); on.needsYou(); }
  }
  function editLine(row) {
    const line = el('div', 'rv-edit'), key = nameOf(row), input = editor(row, drafts.get(key), next => drafts.set(key, next));
    const use = actionButton(t('pagesStrategy.use'), 'secondary', () => correct(row, drafts.get(key), off => { use.disabled = cancel.disabled = off; }));
    const cancel = actionButton(t('pagesCommon.cancel'), 'secondary', () => { drafts.delete(key); draw(); });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && row.kind !== 'long' && row.kind !== 'choice') { event.preventDefault(); use.click(); }
      if (event.key === 'Escape') { event.stopPropagation(); cancel.click(); }
    });
    line.append(input, use, cancel);
    line.field = input;
    return line;
  }
  function startEdit(row) {
    drafts.set(nameOf(row), row.value);
    draw();
    const line = [...root.querySelectorAll('.rv-row')].find(node => node.rowName === nameOf(row));
    line?.querySelector('input, select, textarea, button')?.focus?.();
  }
  function act(row) {
    if (row.saved) return null;   // an earlier step's: the page does not ask it now
    if (row.kind === 'file' && row.readable) return actionButton(w('change'), 'secondary', () => pickFile(row));
    if (row.kind === 'page' || row.kind === 'file' || !row.readable) return actionButton(t('helperFlow.watchLive'), 'secondary', () => on.showLive(), 'eye');
    if (row.doc) return actionButton(w('change'), 'secondary', () => startEdit(row));
    const edit = el('button', 'secondary', icon('edit'));
    edit.ariaLabel = w('edit', {question: row.label});
    edit.addEventListener('click', () => startEdit(row));
    return edit;
  }
  function rowNode(row) {
    const node = el('li', 'rv-row'), head = el('span', 'rv-q', titleOf(row)), editing = drafts.has(nameOf(row));
    node.rowName = nameOf(row);
    const said = row.saved ? w('saved', {time: date(data.savedAt || Date.now(), {timeStyle: 'short'})}) : isChanged(row) ? w('changed') : row.draft ? t('pagesNextStep.readDraftTitle', {count: 1}) : '';
    if (said) head.append(el('span', row.saved ? 'rv-said' : 'rv-said is-changed', said));
    node.append(head);
    if (editing) { node.append(editLine(row)); return node; }
    const quiet = !row.readable || (!row.value && row.kind !== 'tick');
    if (row.doc && files.includes(row.value)) node.append(fileLink(session, row.value, on.toast)); else node.append(el('span', `rv-a${row.kind === 'long' && !row.draft ? ' is-long' : ''}${quiet ? ' is-none' : ''}`, answerWords(row)));
    const button = act(row);
    if (button) node.append(button);
    return node;
  }
  function group(title, beside, rows) {
    const node = el('section', ''), head = el('div', 'rv-head'), list = el('ul', 'rv-list');
    head.append(el('h4', '', title), ...(beside ? [beside] : []));
    list.append(...rows.map(rowNode));
    node.append(head, list);
    return node;
  }
  function draw() {
    marks = marksNow();
    if (review.state === 'reading') { const line = el('p', 'muted small rv-wait'); line.append(el('span', 'spinner'), el('span', '', w('reading'))); root.replaceChildren(line); return; }
    if (review.state === 'silent') { const box = el('div', 'rv-wait'); box.append(el('span', 'muted small', w('silent')), actionButton(w('readAgain'), 'secondary', () => read(), 'refresh')); root.replaceChildren(box); return; }
    const {first, rest, rejects} = reviewGroups(data, knockouts(), unread());
    // Kept where the person is typing: the box with the cursor is drawn again only by their own press.
    const at = document.activeElement, typing = root.contains?.(at) && at.closest?.('.rv-row')?.rowName, from = at?.selectionStart, to = at?.selectionEnd;
    root.replaceChildren(...(first.length ? [group(w('first'), rejects ? el('b', 'ss-need-knock', t('pagesDetails.knockout')) : null, first)] : []), ...(rest.length ? [group(w('rest'), el('span', 'muted small', w('order')), rest)] : []));
    if (!typing) return;
    const field = [...root.querySelectorAll('.rv-row')].find(node => node.rowName === typing)?.querySelector('input, textarea, select');
    field?.focus();
    if (field && from != null) { try { field.setSelectionRange(from, to); } catch { /* a number or date box has no caret position to restore */ } }
  }
  draw();
  return review;
}
