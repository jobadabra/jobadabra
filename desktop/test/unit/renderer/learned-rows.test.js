// Profile → What we learned, the rows (owner, 24 Dec 2026, "Yes, with the 2 changes" on the picture): a guess is confirmed in one press, a question is set aside, an open answer shows the exact words typed, and
// Undo and Delete wait for the page's Save. Fictional answers; no store, no AI.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pageBar, pressSave} from '../../page-bar.js';
import {install} from '../../tiny-dom.js';

const body = install();
globalThis.localStorage = {getItem: () => null, setItem: () => {}};
const ITEMS = [{id: 'h', type: 'heading_2', text: 'Learned from forms'}, {id: 'a', type: 'bulleted_list_item', text: 'Team you like to work in: Small teams'}, {id: 'b', type: 'bulleted_list_item', text: 'Work on call?: Yes (guess)'},
  {id: 'c', type: 'bulleted_list_item', text: 'Shift work?: No (guess)'}];
const FORMAT = {kind: 'text', control: 'text', options: []};
const GUESS = {key: 'k1', question: 'Work on call?', proposal: 'Yes', format: FORMAT, details: {kind: 'taught', guess: true, line: 'Learned: Yes'}}, ASK = {key: 'k2', question: 'Days of travel?', company: 'Contoso', format: FORMAT};
const calls = [];
let refuse = false;
globalThis.window.pilot = new Proxy({
  textOutline: async name => ({ok: true, items: name === 'answers' ? ITEMS : [], store: 'sqlite', link: null}),
  textEdit: async (name, changes) => { calls.push(['edit', changes]); return {ok: true, items: ITEMS}; },
  openQuestions: async () => ({details: [], learned: [GUESS, ASK], letter: null, hidden: [], consent: 0, notLearned: []}),
  learnedSources: async () => ({words: {'team you like to work in': [{label: 'Which team suits you?', words: 'small ones, we own it all', company: 'Fabrikam', at: Date.UTC(2026, 11, 18, 10)}]}, quotes: [['Team you like to work in: Small teams']]}),
  learnedLabels: async () => ({'on call rota': 'Work on call?'}),
  formFills: async () => ({runs: [{id: 'f1', created_at: '2026-12-21T10:00:00Z', fields: {company: 'Northwind', data: {fields: [{label: 'On call rota'}]}}}]}),
  answerQuestion: async (...given) => { calls.push(['answer', ...given.slice(0, 2)]); return refuse ? {ok: false, error: 'offline'} : {ok: true}; },
  dismissQuestion: async (...given) => { calls.push(['dismiss', ...given]); return {ok: true}; },
}, {get: (all, key) => all[key] || (() => null)});
const settled = () => new Promise(resolve => setTimeout(resolve, 20));
const node = Object.assign(globalThis.document.createElement('div'), {id: 'answers-body'});
body.append(node);
await (await import('../../../renderer/pages/application-answers.js')).loadApplicationAnswers();
await settled();
const rowOf = words => node.querySelectorAll('.qa-row').find(row => row.textContent.includes(words));
const button = (from, name) => from.querySelectorAll('button').find(each => each.textContent === name);

test('a guess is listed once, to check; one the drawer has no room for stays in the list as our guess, never as confirmed', () => {
  assert.equal(node.querySelectorAll('.qa-row').filter(row => row.textContent.includes('Work on call?')).length, 1);
  assert.match(rowOf('Work on call?').textContent, /Our suggestion, from the Northwind form · 21 Dec/);
  assert.match(rowOf('Shift work?').textContent, /Our guess/);
  assert.equal(node.querySelectorAll('.segmented button').map(each => each.textContent).join(' | '), 'All 4 | To check 2 | Confirmed 1');
});

test('"Yes, that\'s right" saves that one answer, as an orange outline; a failed save gives the buttons back', async () => {
  const yes = button(rowOf('Work on call?'), 'Yes, that’s right');
  assert.ok(yes.classList.contains('is-signal') && !yes.classList.contains('primary'));
  refuse = true;
  yes.click();
  await settled();
  assert.ok(!yes.disabled, 'it can be pressed again');
  refuse = false;
  button(rowOf('Work on call?'), 'Yes, that’s right').click();
  await settled();
  assert.deepEqual(calls.splice(0), [['answer', 'k1', 'Yes'], ['answer', 'k1', 'Yes']]);
});

test('"Don\'t ask again" sets the question aside', async () => {
  button(rowOf('Days of travel?'), 'Don’t ask again').click();
  await settled();
  assert.deepEqual(calls.splice(0), [['dismiss', 'k2', 'Days of travel?', true]]);
});

test('an open answer shows the exact words, their form and the real count', () => {
  assert.match(rowOf('Team you like').textContent, /Small teams.*You told Fabrikam · 18 Dec · used in 1 form/);
  rowOf('Team you like').click();
  assert.match(node.querySelector('.qa-panel').textContent, /You wrote“small ones, we own it all”On this formFabrikam · 18 Dec · Which team suits you\?/);
});

test('Delete and Undo change nothing before Save; "Keep it" takes them back', async () => {
  button(node.querySelector('.qa-panel'), 'Delete').click();
  assert.match(rowOf('Team you like').textContent, /Will be deleted once you save/);
  assert.deepEqual(calls, []);
  button(rowOf('Team you like'), 'Keep it').click();
  assert.match(rowOf('Team you like').textContent, /Small teams/);
  assert.equal((await pageBar(node)).hidden, true, 'nothing is left to save');
  button(node.querySelector('.qa-panel'), 'Undo, ask me again').click();
  assert.match(rowOf('Team you like').textContent, /Will be asked again once you save/);
  button(rowOf('Team you like'), 'Keep it').click();
  button(node.querySelector('.qa-panel'), 'Delete').click();
  await pressSave(node);
  assert.deepEqual(calls.splice(0), [['edit', [{op: 'remove', id: 'a', was: 'Team you like to work in: Small teams'}]]]);
});
