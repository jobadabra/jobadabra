// A01 (the 0.9.71 retest, via coordinator 27; owner: "Build it, show me first"): a held form's Applying row names the question left (its one button: next-step.test.js); each asked field has its own "Use for this job", which writes that one field into the held page. Fictional data, no page, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const used = [];
globalThis.window.pilot = {sessionAnswerHeld: async (id, answers) => { used.push([id, answers]); return {ok: true, written: answers.map(one => ({label: one.label, found: true, ok: true})), judged: true}; }, rememberAnswer: async () => ({ok: true})};
const {turnAction, nextLine} = await import('../../../renderer/pipeline-stage.js');
const {askedItems, shortQuestion} = await import('../../../renderer/asked-items.js');
const held = pending => ({id: 'h1', kind: 'form', status: 'running', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', pending}});

test('one question left: the row names it', () => {
  const item = held(['Expected annual salary (GBP)']);
  assert.deepEqual(turnAction(item), ['AnswerNamed', {question: 'Expected annual salary (GBP)', count: 0}]);
  assert.equal(nextLine('needs', '', item), 'Your turn: answer “Expected annual salary (GBP)”');
});

test('more questions: the first is named, plus how many more', () => {
  const item = held(['What is your notice period?', 'Expected annual salary (GBP)', 'Do you need a visa?']);
  assert.equal(nextLine('needs', '', item), 'Your turn: answer “What is your notice period?” and 2 more');
});

test('fields with no name are still counted', () => {
  assert.deepEqual(turnAction({id: 'f', kind: 'form', status: 'running', live: true}, {left: 2}), ['Answer', {count: 2}], 'unnamed fields are still counted');
});

test('the row reads the drawer\'s own form report first, so a held form whose stored state names nothing still names its question', () => {
  const item = held([]);
  assert.deepEqual(turnAction(item, {left: 1, form: {pending: ['Expected annual salary (GBP)']}}), ['AnswerNamed', {question: 'Expected annual salary (GBP)', count: 0}]);
  assert.deepEqual(turnAction(item, {left: 1}), ['Answer', {count: 1}], 'no report: the count, as before');
});

test('a form open in the person\'s Chrome names its questions too', () => {
  const chrome = {id: 'c1', kind: 'form', status: 'running', live: true};
  assert.equal(nextLine('needs', '', chrome, {left: 2, form: {pending: ['Notice period', 'Salary']}}), 'Your turn: answer “Notice period” and 1 more');
});

test('the row counts what the drawer lists, agreements too; an agreement alone is ticked, not answered', () => {
  const item = held(['Salary']), both = {pending: ['Salary'], manual: ['I agree']};
  assert.equal(nextLine('needs', '', item, {form: both}), 'Your turn: answer “Salary” and 1 more');
  assert.equal(askedItems(both).length, 2, 'the drawer lists the same two');
  assert.equal(nextLine('needs', '', item, {form: {pending: [], manual: ['I agree']}}), 'Your turn: tick “I agree”');
});

test('a button names a question by its short name', () => {
  assert.equal(shortQuestion('Expected annual salary (GBP) *'), 'Expected annual salary');
  assert.equal(shortQuestion('(GBP)'), '(GBP)');
});
