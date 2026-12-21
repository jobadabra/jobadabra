// "Use" from the app on a question longer than the 120 characters the app keys it by (A114): it must fill that field, and fill neither of two that share those characters.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
import * as review from '../../../lib/review.js';

const code = fs.readFileSync(new URL('../../../../extension/page/propose.js', import.meta.url), 'utf8');
const LEAD = 'Please describe, with a concrete example from your own work, how you have designed a crawler that stays polite to the sites it';
const ONE = `${LEAD} reads while keeping its index fresh?`;
function page(labels) {
  const inputs = Object.fromEntries(labels.map((_, at) => [`q${at}`, {isConnected: true, type: 'text', value: '', dataset: {}, getAttribute: () => null, hasAttribute: () => false, closest: () => null}]));
  const window = {
    __jobadabraRequired: {clean: value => value.trim()}, __jobadabraReadBack: {answered: el => !!el.value},
    __jobadabraDescribeForm: async () => labels.map((label, at) => ({field: `q${at}`, label})),
    __jobadabraExtensionFill: async ([{field, value}]) => { inputs[field].value = value; return {filled: 1}; },
  };
  vm.runInNewContext(code, {window, document: {documentElement: {className: ''}, getElementById: id => inputs[id], querySelector: () => null}});
  return {use: window.__jobadabraFillOne, inputs};
}
/** The label the app sends the page for a "Use" on `shown`. */
function sentFor(shown) {
  const id = `s${Math.random()}`;
  review.queueFill(id, shown, 'answer');
  return review.report([{id, url: 'https://jobs.example.test/a', title: 't', company: 'c', live: true}], {session: id, url: 'https://jobs.example.test/a'}).commands[0].fill.label;
}

test('Use fills a question longer than 120 characters', async () => {
  assert.ok(ONE.length > 120);
  const {use, inputs} = page([ONE, 'Phone']);
  assert.equal((await use(sentFor(ONE), 'answer')).ok, true);
  assert.equal(inputs.q0.value, 'answer');
});

const LEFT = `${LEAD} reads and what you would change today?`;
test('two questions with the same first 120 characters: the cut key fills neither, the whole wording fills its own', async () => {
  const {use, inputs} = page([ONE, LEFT]);
  assert.equal((await use(ONE.slice(0, 120), 'answer')).ok, false);
  assert.deepEqual([inputs.q0.value, inputs.q1.value], ['', '']);
  assert.equal((await use(LEFT, 'second')).ok, true);
  assert.deepEqual([inputs.q0.value, inputs.q1.value], ['', 'second']);
});

test('an answer saved before, under the cut key alone, still lands when only one field begins with it', async () => {
  const {use, inputs} = page([ONE, 'Phone']);
  assert.equal((await use(ONE.slice(0, 120), 'old')).ok, true);
  assert.equal(inputs.q0.value, 'old');
});

test('a cut key saved before is not taken for the field whose whole words equal it when a longer one begins with it', async () => {
  const {use, inputs} = page([ONE.slice(0, 120), ONE]);
  assert.equal((await use(ONE.slice(0, 120), 'answer')).ok, false);
  assert.deepEqual([inputs.q0.value, inputs.q1.value], ['', '']);
});
