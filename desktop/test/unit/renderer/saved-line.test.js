// The quiet line under a drawer answer (owner's picture, 23 Dec 2026, "Yes, build it"): the general words it was saved in with Change, or "Kept with this application".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {setLocale} = await import('../../../i18n/index.js');
setLocale('en');
const {savedLine} = await import('../../../renderer/pages/saved-line.js');
const {whenClear} = await import('../../../renderer/toast-place.js');
const record = () => ({question: 'Main programming language', answer: 'Mostly Go'});

test('saved for next time names the general words; one-job answers say they stay; unknown says nothing', () => {
  const line = savedLine({record: record()});
  assert.match(line.textContent, /Saved for next time: Main programming language · Mostly Go/);
  assert.match(line.textContent, /Change/);
  assert.equal(savedLine({here: true}).textContent, 'Kept with this application');
  assert.equal(savedLine(null), null);
  assert.equal(savedLine(undefined), null);
});

test('a fact of Your details is named without Change: it is changed there', () => {
  assert.doesNotMatch(savedLine({record: {...record(), home: 'Your details'}}).textContent, /Change/);
});

test('Change saves that very record and the line then says the new words; a refusal keeps what was typed', async () => {
  const calls = [];
  let reply = {ok: false, error: 'That line changed.'};
  globalThis.window.pilot = {answerQuestion: async (...args) => { calls.push(args); return reply; }};
  const saved = {record: record()}, line = savedLine(saved);
  line.querySelector('a').click();
  const input = line.querySelector('textarea');
  input.value = 'Go and Python';
  input.dispatch('input');
  const press = async () => { line.querySelector('button').click(); await new Promise(resolve => setImmediate(resolve)); };
  await press();
  assert.equal(input.value, 'Go and Python');
  assert.match(line.textContent, /That line changed/);
  reply = {ok: true};
  await press();
  assert.deepEqual(JSON.parse(calls[1][0].slice('details:taught:'.length)), {page: 'answers', label: 'Main programming language', value: 'Mostly Go'});
  assert.equal(calls[1][1], 'Go and Python');
  assert.match(line.textContent, /Go and Python/);
});

test('a saved Yes or No is changed with its two buttons, not a text box', async () => {
  const calls = [];
  globalThis.window.pilot = {answerQuestion: async (...args) => { calls.push(args); return {ok: true}; }};
  const line = savedLine({record: {question: 'Willing to travel', answer: 'Yes'}});
  line.querySelector('a').click();
  assert.equal(line.querySelector('textarea'), null);
  const press = async word => { line.querySelectorAll('button').find(node => node.textContent.trim() === word).click(); await new Promise(resolve => setImmediate(resolve)); };
  const yes = line.querySelectorAll('button').find(node => node.textContent.trim() === 'Yes');
  line.querySelector('.segmented').dispatch('keydown', {key: 'Enter', target: yes});
  assert.ok(line.querySelectorAll('button').some(node => node.textContent.trim() === 'No'), 'Enter on a choice picks it, it does not close the editor');
  await press('No');
  await press('Save');
  assert.equal(calls[0][1], 'No');
  assert.match(line.textContent, /Willing to travel · No/);
});

test('a toast that can wait comes only once the others are gone', () => {
  const toasts = {children: [1]}, shown = [], waits = [];
  whenClear(toasts, () => shown.push(1), fn => waits.push(fn));
  assert.equal(shown.length, 0);
  toasts.children = [];
  waits.shift()();
  assert.equal(shown.length, 1);
});
