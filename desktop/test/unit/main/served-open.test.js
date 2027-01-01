// A form our server filled that still has required questions open: they come with its hand-off (`night.open`), and the row and the card ask them like any closed form's.
// Why (24 Dec 2026, A333, seen live): such a form came back with a count only ("1 left"); its row said Continue, no question was named, and nobody could answer without opening the form again.
// The shape is agreed with the site's side (session hs): [{label, kind: text | choice | tick | file, options}], required questions only, the employer's own wording, never an answer. Fictional data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {openOf} from '../../../lib/ready-handoff.js';
import {allStates, noteServed} from '../../../lib/review.js';
import {askedItems} from '../../../renderer/asked-items.js';
import {leftClosed, openHere} from '../../../renderer/application-state.js';
import {liveButtons, sessionCard} from '../../../renderer/live-card.js';
import {nextStep} from '../../../renderer/next-step.js';

const BOARD = 'Do you currently hold any active directorships, board memberships, or significant ownership stakes in any external businesses or entities?';
const NIGHT = {role: 'form', answers: [], open: [{label: BOARD, kind: 'choice', options: ['Yes', 'No']}]};
const PAGE = [{id: 'q-board', type: 'select-one', label: BOARD, value: '', picked: false}, {id: 'q-salary', type: 'text', label: 'Expected salary', value: ''}];   // the hand-off's snapshot: where each question sits
const stateOf = id => allStates().find(state => state.id === id);
const held = id => ({id, url: 'https://jobs.example.test/apply', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'server_needs_you', manualOverride: true, kept: true, server: {why: 'answer', left: 1, saved: true}}});   // words-ok: our own hand-off reason id

test('the one open question is asked on the row and in the drawer, with its choices, whole', () => {
  const open = openOf(NIGHT, PAGE);
  assert.deepEqual(open, [{label: BOARD, kind: 'choice', options: ['Yes', 'No'], field: 'q-board'}]);
  assert.equal(noteServed('served-1', open, {left: 1, filled: 16}), true);
  const form = stateOf('served-1'), [asked] = askedItems(form);
  assert.deepEqual([form.left, form.total, form.served, form.ready], [1, 17, true, false]);
  assert.deepEqual([asked.kind, asked.options, asked.shown], ['choice', ['Yes', 'No'], BOARD], 'a question longer than the key is shown whole');
  assert.deepEqual([openHere(form).length, leftClosed(form).length], [1, 1]);
  const [step, values] = nextStep(held('served-1'), {form, closed: true});
  assert.deepEqual([step, values.question, values.count], ['AnswerNamed', BOARD, 0], 'Answer, with the question, not Continue');
  const card = sessionCard(held('served-1'), {asks: 1, open: 1, left: 1, closed: true});
  assert.deepEqual([card.kind, card.asks, card.open, card.saved], ['served', 1, 1, true], 'the drawer keeps its own words and lists the question with a box');
  assert.equal(sessionCard(held('served-1'), {closed: true}).asks, undefined, 'none named: the card as it was');
  assert.deepEqual([liveButtons(card).row, liveButtons({...card, open: 0}).row, liveButtons(sessionCard(held('served-1'), {closed: true})).row], [['answerHere'], ['continueFilling'], ['fillAgain']], 'Answer until the box is filled, then Continue');
  assert.equal(nextStep(held('served-1'), {form, closed: true, drafts: {[asked.label]: 'No'}})[0], 'Continue', 'answered here: Continue puts it into the kept form');
});

test('what only the page can take is counted and left to the page: a file, a tick, a choice whose list was never read', () => {
  const open = openOf({open: [{label: 'Portfolio', kind: 'file', options: []}, {label: 'I confirm the above is true', kind: 'tick'}, {label: 'Notice period', kind: 'choice', options: []}, {label: 'Expected salary', kind: 'text'}]}, PAGE);
  noteServed('served-2', open, {left: 4, filled: 3});
  const form = stateOf('served-2');
  assert.deepEqual(askedItems(form).map(one => [one.label, one.kind]), [['Portfolio', 'page'], ['I confirm the above is true', 'tick'], ['Notice period', 'page'], ['Expected salary', 'text']], 'in the form\'s own order');
  assert.deepEqual([openHere(form).map(one => one.label), leftClosed(form).length], [['Expected salary'], 4], 'one box here; the row counts all four');
});

test('the server\'s count may be larger than what it named: the number is the server\'s', () => {
  noteServed('served-3', openOf({open: [{label: 'Expected salary', kind: 'text'}]}), {left: 3, filled: 5});
  assert.deepEqual([stateOf('served-3').left, stateOf('served-3').total], [3, 8]);
});

test('held to its shape: no list, no row; a question answered since, an unknown kind, too many, too long', () => {
  assert.equal(openOf({role: 'form', answers: []}), null, 'an older server sends none: the row stays as it was');
  assert.equal(openOf(null), null);
  assert.equal(noteServed('served-4', null), false);
  assert.equal(noteServed('served-4', []), false, 'nothing named: nothing written');
  const fields = [{id: 'salary', type: 'text', label: 'Expected salary', value: '120000'}];
  assert.deepEqual(openOf({open: [{label: 'Expected salary', kind: 'text'}, {label: 'Why us?', kind: 'essay', options: ['x']}]}, fields), [{label: 'Why us?', kind: 'text', options: [], field: ''}], 'typed in the live view after the fill: not asked; an unknown kind is a text, with no options');
  const long = `Tell us about a system you built ${'z'.repeat(150)}`;
  assert.deepEqual(openOf({open: [{label: long.slice(0, 120), kind: 'text'}, {label: 'Notice', kind: 'text'}]}, [{id: 'q1', type: 'text', label: long, value: 'An answer'}, {id: 'q2', type: 'text', label: 'Notice period in weeks', value: ''}]).map(each => each.label), ['Notice'],
    'the fill\'s record cuts a label the snapshot keeps whole: a cut text the whole one begins with is the same question; an empty field is still asked');
  const many = openOf({open: Array.from({length: 20}, (_, i) => ({label: `Question ${i}`, kind: 'choice', options: Array.from({length: 400}, (_, n) => `Option ${n} ${'x'.repeat(200)}`)}))});
  assert.deepEqual([many.length, many[0].options.length, many[0].options[0].length], [12, 300, 150]);   // a country list fits whole (31 Dec 2026); a longer one is still held
  assert.equal(openOf({open: [{label: `  A   long\n question ${'y'.repeat(400)}`, kind: 'text'}]})[0].label.length, 300);
});

test('a short filled label never hides a longer open question that begins with it, nor gives it its place', () => {
  const fields = [{id: 'n', type: 'text', label: 'Name', value: 'Ada Example'}, {id: 'p', type: 'text', label: 'Phone', value: '+1 555 0100'}];
  assert.deepEqual(openOf({open: [{label: 'Name of reference', kind: 'text'}, {label: 'Phone type', kind: 'text'}]}, fields).map(each => [each.label, each.field]), [['Name of reference', ''], ['Phone type', '']]);
  assert.deepEqual(openOf({open: [{label: 'Name', kind: 'text'}, {label: 'PHONE *', kind: 'text'}]}, fields), [], 'the same words, however written, are the same question');
});

test('a page of this session that reported its own state is never overwritten', () => {
  noteServed('served-5', openOf({open: [{label: 'Expected salary', kind: 'text'}]}), {left: 1, filled: 2});
  assert.equal(noteServed('served-5', openOf({open: [{label: 'Another', kind: 'text'}]}), {left: 1}), false);
  assert.deepEqual(stateOf('served-5').pending, ['Expected salary']);
});

// 27, 24 Dec 2026: "a choice (radio, dropdown) answered in the drawer must reach the reopened form and not be asked again". Running it showed it did not: the kept form knew no field for a
// question the server left open, so the answer was refused ("not saved") and Continue never started.
test('an answer given in the drawer to a dropdown, a radio group and a text the server left open goes into the kept form, as the person\'s own, and is not asked again', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'served-open-')); t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const kept = createKeptForms(dir, {now: () => Date.UTC(2026, 11, 24, 8)}), JOB = 'https://jobs.example.test/apply';
  const fields = [{id: 'name', type: 'text', label: 'Full name', value: 'Ada Example'}, {id: 'q-board', type: 'select-one', label: BOARD, value: '', picked: false},
    {id: 'r1', name: 'relocate', type: 'radio', label: 'Are you willing to relocate?', value: false}, {id: 'r2', name: 'relocate', type: 'radio', label: 'Are you willing to relocate?', value: false},
    {id: 'q-notice', type: 'text', label: 'Notice period', value: ''}, {id: 'a', type: 'text', label: 'Reference', value: ''}, {id: 'b', type: 'text', label: 'Reference', value: ''}];
  const night = {role: 'form', answers: [], open: [{label: BOARD, kind: 'choice', options: ['Yes', 'No']}, {label: 'Are you willing to relocate?', kind: 'choice', options: ['Yes', 'No']}, {label: 'Notice period', kind: 'text'}, {label: 'Reference', kind: 'text'}]};
  assert.ok(kept.saveServed('s1', JOB, {url: JOB, snapshot: {fields, files: []}, night}));
  const open = openOf(night, fields);
  assert.deepEqual(open.map(each => each.field), ['q-board', 'relocate', 'q-notice', ''], 'a dropdown by its id, a radio group by its name; two fields with the same words: no place');
  assert.equal(kept.answerMine('s1', BOARD, 'No'), false, 'before its place is known the answer has nowhere to go');
  kept.noteOpen('s1', JOB, open);
  assert.deepEqual([kept.answerMine('s1', BOARD, 'No'), kept.answerMine('s1', 'Are you willing to relocate?', 'Yes'), kept.answerMine('s1', 'Notice period', '1 month')], [true, true, true]);
  const now = kept.keptAnswers('s1').answers, of = field => now.find(each => each.field === field)?.answer;
  assert.deepEqual([of('q-board').value, of('q-board').mine, of('relocate').value, of('q-notice').value], ['No', true, 'Yes', '1 month']);
  const again = kept.answersFor(`${JOB}#jobpilotto-fill=s1`, [{field: 'q-board', label: BOARD}, {field: 'relocate', label: 'Are you willing to relocate?'}], JOB);
  assert.deepEqual(again.answers.map(each => [each.field, each.value]), [['q-board', 'No'], ['relocate', 'Yes']], 'the next fill types them: neither is asked a second time');
  noteServed('served-6', open, {left: 4, filled: 1});
  assert.deepEqual(askedItems(stateOf('served-6')).map(one => one.kind), ['choice', 'choice', 'text', 'page'], 'the one with no place waits for the page: no box that could not keep its answer');
});
