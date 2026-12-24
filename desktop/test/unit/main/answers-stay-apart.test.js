// A saved answer is never hidden behind another one: only two equal answers are folded, whatever the AI says, so a form always finds the one it asks for (A307, 24 Dec 2026). Everyone here is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {factsOf} from '../../../lib/base-facts.js';
import {history} from '../../../lib/fact-history.js';
import {unfold} from '../../../lib/fact-unfold.js';
import * as questions from '../../../lib/questions.js';
import * as sections from '../../../lib/profile-sections.js';
import {sameAnswer} from '../../../lib/same-answer.js';
import {createStorage} from '../../../lib/storage.js';

const fresh = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-apart-')), storage = createStorage(dir, {encrypt: v => v, decrypt: v => v});
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  storage.saveSettings({store: 'sqlite'});
  return storage;
};
// An AI that wrongly calls every answer the same as the first saved line.
const wrong = {client: {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({items: [{id: 'q', home: 'availability', topic: 'pay', meaning: 'm', clarity: 'clear', same_fact: 's1', says: 'same'}]})}]})}}};
const lines = async storage => (await sections.read(storage)).availability;

test('two different answers both stay readable by every fill, even when the AI calls them the same', async t => {
  for (const [name, first, second] of [
    ['per month and per year', ['Salary expectation, US', '60000 USD/year'], ['Expected salary (in USD, monthly)', '5,000']],
    ['the same number per month and per year', ['Pay in USD per year', '5,000'], ['Expected salary (in USD, monthly)', '5,000']],
    ['on site and remote', ['Day rate on site', 'EUR 410'], ['Day rate remote', 'EUR 370']],
    ['the condition in the answer', ['Day rate', '410 EUR/day on site'], ['Your day rate?', '410 EUR/day remote']],
    ['two cities', ['Salary expectation, Lyon', 'EUR 52,000'], ['Salary expectation, Lille', 'EUR 48,000']],
    ['employee and contractor', ['Notice period as an employee', '3 months'], ['Notice period as a contractor', '2 weeks']],
    ['expected and minimum', ['Expected salary', 'EUR 90,000'], ['Minimum salary', 'EUR 80,000']],
    ['gross and net', ['Salary, gross', 'EUR 90,000'], ['Salary, net', 'EUR 90,000']],
    ['two currencies', ['Salary', 'EUR 90,000'], ['Salary in CHF', '90,000']],
  ]) {
    const storage = fresh(t);
    await sections.save(storage, 'availability', [{label: first[0], value: first[1]}]);
    await questions.remember(storage, second[0], second[1], undefined, {ai: wrong});
    assert.deepEqual((await lines(storage)).map(line => [line.label, line.value]), [first, second], name);
    const read = await factsOf(storage);
    for (const [label, value] of [first, second]) assert.equal(read.find(fact => fact.label === label)?.value, value, `${name}: ${label}`);
  }
});

test('an amount never takes the empty "Salary expectation" line: the question that says what it is for stays with it', async t => {
  const storage = fresh(t);
  await sections.save(storage, 'availability', [{label: 'Salary expectation', value: '❓'}]);
  await questions.remember(storage, 'Day rate remote', 'EUR 370', undefined, {ai: wrong});
  assert.ok((await lines(storage)).some(line => line.label === 'Day rate remote' && line.value === 'EUR 370'));
});

test('equal means equal: the same words, amount or duration; anything else is another answer', () => {
  const equal = (a, b) => sameAnswer({label: 'x', value: a}, {label: 'y', value: b});
  for (const [a, b] of [['Yes', 'yes.'], ['120000 CHF/year', "CHF 120'000 per year"], ['120000 CHF/year', 'CHF 120,000'], ['1 month', '1 months'], ['zwei Monate', 'Zwei  Monate']]) assert.equal(equal(a, b), true, `${a} | ${b}`);
  for (const [a, b] of [['120000 CHF/year', '10,000 CHF/month'], ['410', '370'], ['1.5', '15'], ['410 remote', '410'], ['none', '0 months'], ['30 days', '1 month'], ['', '']]) assert.equal(equal(a, b), false, `${a} | ${b}`);
});

test('an answer an earlier build folded into a different one gets its line back, once; an equal one stays folded', async t => {
  const storage = fresh(t), at = '2026-12-24T11:00:00.000Z', year = {label: 'Salary expectation, US', value: '60000 USD/year', kind: 'salary'}, notice = {label: 'Notice period', value: '3 months', kind: 'duration'};
  await sections.save(storage, 'availability', [year, notice]);
  const month = {label: 'Expected salary (in USD, monthly)', value: '5,000'};
  storage.saveSettings({factHistory: [{question: month.label, value: month.value, fact: year.label, at}, {question: 'Your notice?', value: '1 month', fact: notice.label, at}, {question: notice.label, value: '1 month', fact: notice.label, at: '2026-12-24T12:00:00.000Z'}]});
  await assert.rejects(unfold(storage, {save: async () => {}}), /did not save/);
  assert.equal(await unfold(storage), 1);
  assert.deepEqual(await lines(storage), [year, notice, month], 'the old "1 month" agreed with the fact then: it does not come back after the fact changed');
  assert.equal(history(storage).length, 3, 'the history keeps every answer');
  await sections.save(storage, 'availability', [year, notice]);
  assert.equal(await unfold(storage), 0, 'a line the person removed afterwards stays removed');
});

test('an equal answer folded now is never brought back when the fact changes later', async t => {
  const storage = fresh(t);
  await sections.save(storage, 'availability', [{label: 'Notice period', value: '1 month'}]);
  await questions.remember(storage, 'Your notice?', '1 month', undefined, {ai: wrong});
  await sections.save(storage, 'availability', [{label: 'Notice period', value: '3 months'}]);
  assert.equal(await unfold(storage), 0);
  assert.deepEqual(await lines(storage), [{label: 'Notice period', value: '3 months'}]);
});
