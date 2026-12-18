// lib/salary-markets.js: which salary fact is for a job's market, judged by the AI from the place and the labels, validated and kept.
// Owner's 0.9.71 retest A11: a London job found no "Salary expectation, United Kingdom" because the market was matched by words.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FILE, marketFor} from '../../../lib/salary-markets.js';

const storageOf = () => { const files = {}; return {files, readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }}; };
const clientOf = label => { const asks = []; return {asks, messages: {create: async request => { asks.push(request); return {stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({label})}]}; }}}; };
const LABELS = ['Salary expectation', 'Salary expectation, United Kingdom', 'Salary expectation, Switzerland'];

test('a London job gets the UK fact from one AI call, kept for the next time with no call', async () => {
  const storage = storageOf(), client = clientOf('Salary expectation, United Kingdom');
  assert.equal(await marketFor(storage, 'London', LABELS, {client}), 'Salary expectation, United Kingdom');
  assert.equal(client.asks.length, 1);
  assert.doesNotMatch(client.asks[0].messages[0].content, /\d{4}/, 'the AI sees the place and the labels, never an amount');
  assert.ok(storage.files[FILE]);
  const again = clientOf('Salary expectation, Switzerland');
  assert.equal(await marketFor(storage, 'london', [...LABELS].reverse(), {client: again}), 'Salary expectation, United Kingdom');
  assert.equal(again.asks.length, 0, 'the same place and labels in another order: no second call');
});

test('an answer that is not one of the labels, none, no AI or no place gives no market', async () => {
  assert.equal(await marketFor(storageOf(), 'London', LABELS, {client: clientOf('United Kingdom')}), '');
  assert.equal(await marketFor(storageOf(), 'Tokyo', LABELS, {client: clientOf('none')}), '');
  assert.equal(await marketFor(storageOf(), 'London', LABELS, {client: null}), '');
  const client = clientOf('Salary expectation, United Kingdom');
  assert.equal(await marketFor(storageOf(), '', LABELS, {client}), '');
  assert.equal(client.asks.length, 0);
});
