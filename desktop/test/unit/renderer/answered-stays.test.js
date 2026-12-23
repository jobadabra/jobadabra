// Guard: safety — an answered question keeps its place and shows its answer while the drawer is open, so a second press at the same point can never answer another question in the employer's form.
// Why (A77, 21 Dec 2026, 0.9.81, met live): the answered row vanished about a second after the press, the next question moved up under the pointer and a second press answered it ("Yes" meant for sponsorship went to directorships).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {askedList} = await import('../../../renderer/pages/asked-list.js');
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const button = (node, words) => [...node.querySelectorAll('button')].find(one => words.test(one.textContent));
const change = (node, set, type) => { Object.assign(node, set); for (const run of node.listeners?.[type] || []) run({target: node}); };
const titles = list => [...list.querySelectorAll('.ss-need-title')].map(node => node.textContent);

test('after the page stops asking an answered question, its row stays first, shows the answer, and holds no control; a second press at that point answers nothing', async () => {
  const calls = [], write = async (item, answer, {last}) => { calls.push([item.label, answer.value, last]); return 'done'; }, memory = {};
  const first = askedList({pending: ['Do you need sponsorship?', 'Any directorships?'], choices: [{label: 'Do you need sponsorship?', options: ['Yes', 'No']}, {label: 'Any directorships?', options: ['Yes', 'No']}]}, {write, memory});
  assert.deepEqual(titles(first), ['Do you need sponsorship?', 'Any directorships?']);
  button(first.querySelectorAll('li')[0], /^Yes$/).click(); await settle();
  // The page's next report no longer lists the answered question: the drawer is drawn again.
  const again = askedList({pending: ['Any directorships?'], choices: [{label: 'Any directorships?', options: ['Yes', 'No']}]}, {write, memory});
  assert.deepEqual(titles(again), ['Do you need sponsorship?', 'Any directorships?'], 'nothing moved up');
  const [done, open] = [...again.querySelectorAll('li')];
  assert.match(done.textContent, /Yes/, 'it shows the answer given');
  assert.equal(done.querySelectorAll('button, input, select, textarea').length, 0, 'nothing at that point can be pressed');
  assert.equal(done.querySelector('.ss-need-num').textContent, '✓');
  assert.equal(open.querySelector('.ss-need-num').textContent, '2', 'the open question keeps its number');
  assert.equal(again.left(), 1);
  assert.equal(button(done, /./), undefined);
  assert.deepEqual(calls, [['Do you need sponsorship?', 'Yes', false]], 'only the one answer ever went into the form');
});

test('a question the page asks again is open again, and a new question comes after the ones shown', async () => {
  const write = async () => 'done', memory = {};
  const first = askedList({pending: ['Salary', 'Notice']}, {write, memory});
  change(first.querySelectorAll('li')[0].querySelector('input, textarea'), {value: '70k'}, 'input');
  button(first.querySelectorAll('li')[0], /^Use$/).click(); await settle();
  const second = askedList({pending: ['Notice', 'Visa']}, {write, memory});
  assert.deepEqual(titles(second), ['Salary', 'Notice', 'Visa']);
  const third = askedList({pending: ['Salary', 'Notice', 'Visa']}, {write, memory});
  assert.equal(third.querySelectorAll('li')[0].querySelectorAll('input, textarea').length > 0, true, 'asked again: open again');
});

test('two fields with one label both keep their rows when the list remembers (Codex review on #5091)', () => {
  const state = {pending: ['Phone', 'Phone', 'Notice']}, memory = {};
  assert.deepEqual(titles(askedList(state, {memory})), ['Phone', 'Phone', 'Notice']);
  assert.deepEqual(titles(askedList(state, {memory})), ['Phone', 'Phone', 'Notice'], 'and on the next draw');
});

// Codex review on #5091: the report can drop a question before its write has answered; the row stays, and the next answer still waits its turn and is the last one.
test('a row still being written keeps its place when the report is refreshed, and the run goes on after the last answer', async () => {
  const calls = [], waiting = [], memory = {};
  const write = (item, answer, {last}) => { calls.push([item.label, last]); return new Promise(resolve => waiting.push(resolve)); };
  const choices = ['Sponsorship?', 'Directorships?'].map(label => ({label, options: ['Yes', 'No']}));
  const first = askedList({pending: ['Sponsorship?', 'Directorships?'], choices}, {write, memory});
  button(first.querySelectorAll('li')[0], /^Yes$/).click(); await settle();
  const again = askedList({pending: ['Directorships?'], choices}, {write, memory});
  assert.deepEqual(titles(again), ['Sponsorship?', 'Directorships?'], 'nothing moved up while it was being written');
  button(again.querySelectorAll('li')[0], /^Yes$/).click();
  button(again.querySelectorAll('li')[1], /^No$/).click(); await settle();
  assert.deepEqual(calls, [['Sponsorship?', false]], 'the second waits its turn; a second press on the first writes nothing');
  waiting[0]('done'); await settle(); await settle();
  assert.deepEqual(calls, [['Sponsorship?', false], ['Directorships?', true]]);
  assert.equal(again.querySelectorAll('li')[0].querySelector('.ss-need-num').textContent, '✓');
});

test('a kept agreement still says which one it was (Codex review on #5091)', async () => {
  const memory = {}, write = async () => 'done';
  const agreement = {key: 'k1', type: 'checkbox', agreement: true, label: 'I agree', text: 'I agree to the privacy notice', links: []};
  const first = askedList({pending: ['I agree'], asks: [agreement]}, {write, memory});
  change(first.querySelector('input'), {checked: true}, 'change'); await settle(); await settle();
  const again = askedList({pending: []}, {write, memory});
  assert.match(again.querySelectorAll('li')[0].textContent, /I agree/);
});
