// Profile → About you, the card that asks (renderer/pages/helpful-answers.js): at most three questions with nothing saved, answered on the spot through the drawer's one save; a refused save keeps the words.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {settle} from '../../known-page.js';
import {install} from '../../tiny-dom.js';

const body = install();
globalThis.localStorage = {getItem: () => null, setItem: () => {}};
const text = {kind: 'text', control: 'text', options: []}, yesNo = {kind: 'single', control: 'single', options: ['Yes', 'No']};
const q = (key, format = text, more = {}) => ({key, question: `Question ${key}?`, company: 'Acme Robotics', format, ...more});
let learned = [], saves = [], answer = {ok: true};
globalThis.window.pilot = new Proxy({openQuestions: async () => ({details: [], learned, letter: null, hidden: [], consent: 0}),
  answerQuestion: async (...args) => { saves.push(args); if (answer.ok) learned = learned.filter(each => each.key !== args[0]); return answer; }}, {get: (all, key) => all[key] || (async () => null)});
const make = id => Object.assign(globalThis.document.createElement('div'), {id}), card = make('setting-asks');
card.dataset.profilePanel = 'details';
body.append(card, ...['questions', 'questions-count', 'questions-details', 'questions-error', 'questions-retry', 'questions-review'].map(make));
const {drawHelpful} = await import('../../../renderer/pages/helpful-answers.js');
const {loadQuestions} = await import('../../../renderer/pages/jobs-questions.js');
const show = async list => { learned = list; saves = []; await loadQuestions({force: true}); await settle(); drawHelpful(); };
const rows = () => [...card.querySelectorAll('.known-ask')];
beforeEach(() => { answer = {ok: true}; });

test('three questions at most, the rest behind See all; one with a suggested answer is not asked here', async () => {
  await show([q('a'), q('b'), q('s', text, {proposal: 'Yes'}), q('c'), q('d')]);
  assert.deepEqual(rows().map(row => row.querySelector('b').textContent), ['Question a?', 'Question b?', 'Question c?']);
  assert.match(card.querySelector('#answers-review-go').textContent, /4/);
});

test('nothing to ask: the card is not wanted on the tab', async () => {
  await show([]);
  assert.equal(card.dataset.wanted, '0');
});

test('a short choice saves on its press, this one answer only; then it is gone', async () => {
  await show([q('a', yesNo), q('b')]);
  [...rows()[0].querySelectorAll('button')].find(button => button.textContent === 'Yes').click();
  await settle(40);
  assert.deepEqual(saves.map(args => args.slice(0, 2)), [['a', 'Yes']]);
  assert.deepEqual(rows().map(row => row.querySelector('b').textContent), ['Question b?']);
});

test('typed words are saved on Save only, and a refused save keeps them', async () => {
  answer = {ok: false, error: 'The store is busy'};
  await show([q('a')]);
  const field = () => rows()[0].querySelector('input') || rows()[0].querySelector('textarea');
  field().value = 'Seven people';
  field().dispatch('input');
  assert.deepEqual(saves, [], 'typing saves nothing');
  [...rows()[0].querySelectorAll('button')].find(button => button.textContent === 'Save').click();
  await settle(40);
  assert.deepEqual(saves.map(args => args.slice(0, 2)), [['a', 'Seven people']]);
  assert.equal(field().value, 'Seven people');
});
