// A01 (the 0.9.71 retest, via coordinator 27; owner: "Build it, show me first"): a held form's Applying row names the question left and has one action, "Answer <its name>",
// that opens the drawer on that field; each asked field has its own "Use for this job", which writes that one field into the held page. Fictional data, no page, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const used = [];
globalThis.window.pilot = {sessionAnswerHeld: async (id, answers) => { used.push([id, answers]); return {ok: true, written: answers.map(one => ({label: one.label, found: true, ok: true})), judged: true}; }, rememberAnswer: async () => ({ok: true})};
const {turnAction, nextLine, rowAnswer, shortQuestion} = await import('../../../renderer/pipeline-stage.js');
const {askedItems} = await import('../../../renderer/asked-items.js');
const {closedQuestionsBlock} = await import('../../../renderer/pages/closed-questions.js');
const held = pending => ({id: 'h1', kind: 'form', status: 'running', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', pending}});

test('one question left: the row names it and its one action is "Answer <its name>"', () => {
  const item = held(['Expected annual salary (GBP)']);
  assert.deepEqual(turnAction(item), ['AnswerNamed', {question: 'Expected annual salary (GBP)', count: 0}]);
  assert.equal(nextLine('needs', '', item), 'Your turn: answer “Expected annual salary (GBP)”');
  assert.deepEqual(rowAnswer(item), {label: 'Answer Expected annual salary', question: 'Expected annual salary (GBP)'});
});

test('more questions: the first is named, plus how many more, and the action counts them', () => {
  const item = held(['What is your notice period?', 'Expected annual salary (GBP)', 'Do you need a visa?']);
  assert.equal(nextLine('needs', '', item), 'Your turn: answer “What is your notice period?” and 2 more');
  assert.deepEqual(rowAnswer(item), {label: 'Answer 3 questions', question: 'What is your notice period?'});
});

test('the short name is the field\'s own label without its brackets or end marks, in any language; nothing named: no row action', () => {
  assert.equal(shortQuestion('Erwartetes Jahresgehalt (EUR) *'), 'Erwartetes Jahresgehalt');
  assert.equal(shortQuestion('Préavis ?'), 'Préavis');
  assert.equal(shortQuestion('(GBP)'), '(GBP)', 'a label that is all brackets keeps itself');
  assert.equal(rowAnswer(held(['3 more fields'])), null);
  assert.equal(rowAnswer({id: 'x', status: 'input', question: 'Which notice period?'}), null, 'a Claude session\'s question keeps its own drawer');
  assert.deepEqual(turnAction({id: 'f', kind: 'form', status: 'running', live: true}, {left: 2}), ['Answer', {count: 2}], 'unnamed fields are still counted');
});

test('a pressed Submit or a closed page keeps its own action, never a row Answer', () => {
  assert.equal(rowAnswer({...held(['Salary']), background: {...held(['Salary']).background, attempt: 'a1', reason: 'submission_outcome_unknown'}}), null);
});

test('each asked field has its own "Use for this job": that one field goes into the held page, then it says it is filled', async () => {
  used.length = 0;
  const block = closedQuestionsBlock({pending: ['Expected annual salary (GBP)', 'What is your notice period?']}, {together: true, use: async (question, value) => { used.push([question, value]); return 'done'; }});
  const rows = [...block.querySelectorAll('li')];
  assert.equal(rows.length, 2);
  const [salary] = rows, input = salary.querySelector('input'), use = [...salary.querySelectorAll('button')].find(button => /Use for this job/.test(button.textContent));
  assert.ok(use, 'the salary has its own Use for this job');
  input.value = '85000';
  use.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(used, [['Expected annual salary (GBP)', '85000']], 'only that field, with what was typed');
  assert.equal(use.disabled, true);
  assert.match(salary.textContent, /Filled in the page/);
  assert.doesNotMatch(rows[1].textContent, /Filled/, 'the other question is untouched');
  assert.ok(block.used(), 'the block remembers a field was written');
});

test('an empty answer is never sent; a refused one can be tried again', async () => {
  used.length = 0;
  let reply = 'refused';
  const block = closedQuestionsBlock({pending: ['Notice period']}, {together: true, use: async (question, value) => { used.push([question, value]); return reply; }});
  const use = [...block.querySelectorAll('button')].find(button => /Use for this job/.test(button.textContent)), input = block.querySelector('input');
  use.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(used, [], 'nothing typed: nothing sent');
  input.value = 'One month';
  use.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(use.disabled, false, 'refused: the button is back');
  reply = 'done';
  use.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(used.length, 2);
});

test('without a held page (no use), the block is as before: no per-field Use', () => {
  const block = closedQuestionsBlock({pending: ['Notice period']}, {together: true});
  assert.equal([...block.querySelectorAll('button')].filter(button => /Use for this job/.test(button.textContent)).length, 0);
});

test('the row reads the drawer\'s own form report first, so a held form whose stored state names nothing still names its question', () => {
  const item = held([]);
  assert.deepEqual(turnAction(item, {left: 1, form: {pending: ['Expected annual salary (GBP)']}}), ['AnswerNamed', {question: 'Expected annual salary (GBP)', count: 0}]);
  assert.deepEqual(rowAnswer(item, {left: 1, form: {pending: ['Expected annual salary (GBP)']}})?.question, 'Expected annual salary (GBP)');
  assert.deepEqual(turnAction(item, {left: 1}), ['Answer', {count: 1}], 'no report: the count, as before');
});

test('a form open in the person\'s Chrome names its questions too, but has no row Answer: its drawer has no boxes to open on', () => {
  const chrome = {id: 'c1', kind: 'form', status: 'running', live: true};
  assert.equal(nextLine('needs', '', chrome, {left: 2, form: {pending: ['Notice period', 'Salary']}}), 'Your turn: answer “Notice period” and 1 more');
  assert.equal(rowAnswer(chrome, {left: 2, form: {pending: ['Notice period', 'Salary']}}), null);
});

test('a block drawn again for the same form keeps what the person typed', () => {
  const block = closedQuestionsBlock({pending: ['Notice period', 'Salary']}, {together: true, typed: {'Notice period': 'One month'}});
  assert.deepEqual(block.answers().map(one => [one.question, one.value]), [['Notice period', 'One month'], ['Salary', '']]);
});

test('the row counts what the drawer lists, agreements too; an agreement alone is ticked, not answered', () => {
  const item = held(['Salary']), both = {pending: ['Salary'], manual: ['I agree']};
  assert.equal(nextLine('needs', '', item, {form: both}), 'Your turn: answer “Salary” and 1 more');
  assert.equal(askedItems(both).length, rowAnswer(item, {form: both}).label.match(/\d+/)[0] * 1);
  assert.equal(nextLine('needs', '', item, {form: {pending: [], manual: ['I agree']}}), 'Your turn: tick “I agree”');
});
