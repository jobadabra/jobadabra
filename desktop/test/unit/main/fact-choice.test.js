// One fact, one entry (A307, 24 Dec 2026): a fact's other wordings, two saved answers to one fact, the person's pick and its Undo. Nothing confirmed is dropped, merged or picked by the app. Everyone here is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {answer, pending} from '../../../lib/details-review.js';
import {choose, openChoices} from '../../../lib/fact-choice.js';
import {withWays} from '../../../lib/fact-ways.js';
import {cached, noteJoined} from '../../../lib/question-verdicts.js';
import * as sections from '../../../lib/profile-sections.js';
import {list} from '../../../lib/set-aside.js';
import {undo} from '../../../lib/set-aside-undo.js';
import {createStorage} from '../../../lib/storage.js';
import {groupFacts} from '../../../renderer/fact-group.js';

const PAY = {label: 'Salary expectation, Switzerland', value: '118000 CHF/year', kind: 'salary', note: 'Gross.'}, SHORT = {label: 'Salary expectation in Switzerland', value: 'CHF 110,000'};
const START = {label: 'Earliest start date', value: '1 April 2027'}, WORDED = 'What is your expected salary?';
async function saved(t, lines = [PAY, START, SHORT]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-choice-')), storage = createStorage(dir, {encrypt: v => v, decrypt: v => v});
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  storage.saveSettings({store: 'sqlite'});
  await sections.save(storage, 'availability', lines);
  noteJoined(storage, SHORT.label, PAY.label);
  noteJoined(storage, WORDED, PAY.label);
  return storage;
}
const now = async storage => (await sections.read(storage)).availability;
const facts = async storage => groupFacts(withWays(await now(storage), cached(storage)));

test('a fact is one entry with its other wordings; two answers to it are both listed, none chosen', async t => {
  const storage = await saved(t), [pay, start, ...rest] = await facts(storage);
  assert.deepEqual([pay.line.label, start.line.label, rest.length], [PAY.label, START.label, 0]);
  assert.deepEqual(pay.ways, [SHORT.label, WORDED]);
  assert.deepEqual(pay.answers, [{value: PAY.value, labels: [PAY.label]}, {value: SHORT.value, labels: [SHORT.label]}]);
  assert.deepEqual(await now(storage), [PAY, START, SHORT], 'reading changes nothing');
});

test('two lines the AI called the same are one answer, until one of them changes', () => {
  const line = value => [{label: 'Notice period', value: '4 months'}, {label: 'How long is your notice?', value, of: 'Notice period', agrees: ['4 months', 'none']}];
  assert.equal(groupFacts(line('none'))[0].answers.length, 1);
  assert.equal(groupFacts(line('2 months'))[0].answers.length, 2);
});

test('a wording that joined one which later joined another belongs to the last; two that point at each other lose nothing', () => {
  const lines = [{label: 'A', value: '1'}, {label: 'B', value: '2'}, {label: 'C', value: '3'}];
  const said = pairs => Object.fromEntries(pairs.map(([question, joined]) => [question.toLowerCase(), {question, joined}]));
  assert.deepEqual(groupFacts(withWays(lines, said([['C', 'B'], ['B', 'A']]))).map(group => [group.line.label, group.answers.length]), [['A', 3]]);
  const round = groupFacts(withWays(lines, said([['A', 'B'], ['B', 'A']])));
  assert.deepEqual(round.flatMap(group => [group.line, ...group.others]).map(line => line.label).sort(), ['A', 'B', 'C']);
});

test('the pick is the fact\'s one line, the other is set aside, and Undo puts every line back word for word', async t => {
  const storage = await saved(t);
  assert.deepEqual(await choose(storage, PAY.label, SHORT.value), {ok: true});
  assert.deepEqual(await now(storage), [{label: PAY.label, value: SHORT.value}, START]);
  const [aside, ...more] = list(storage);
  assert.deepEqual([aside.title, aside.value, more.length], [PAY.label, PAY.value, 0]);
  assert.deepEqual((await facts(storage))[0].ways, [SHORT.label, WORDED], 'the wordings stay with the fact');
  assert.deepEqual(await undo(storage, aside.id), {ok: true});
  const back = await now(storage);
  assert.equal(back.length, 3);
  for (const line of [PAY, START, SHORT]) assert.ok(back.some(each => isDeepStrictEqual(each, line)), line.label);
  assert.equal(list(storage).length, 0);
});

test('keeping the fact\'s own answer keeps its kind and note', async t => {
  const storage = await saved(t);
  await choose(storage, PAY.label, PAY.value);
  assert.deepEqual(await now(storage), [PAY, START]);
});

test('Undo after the fact changed again keeps the newer value and brings back only the other line', async t => {
  const storage = await saved(t);
  await choose(storage, PAY.label, PAY.value);
  await sections.save(storage, 'availability', [{...PAY, value: '130000 CHF/year'}, START]);
  assert.deepEqual(await undo(storage, list(storage)[0].id), {ok: true});
  assert.deepEqual(await now(storage), [{...PAY, value: '130000 CHF/year'}, START, SHORT]);
});

test('another line with the same label is not part of the choice and stays', async t => {
  const twin = {label: SHORT.label, value: 'CHF 99,000'}, storage = await saved(t, [PAY, SHORT, twin]);
  await choose(storage, PAY.label, PAY.value);
  assert.ok((await now(storage)).some(line => line.value === twin.value));
});

test('an answer that is not one of the two, or a choice already made, changes nothing; a failed write keeps every line and sets nothing aside', async t => {
  const storage = await saved(t), before = await now(storage);
  assert.equal((await choose(storage, PAY.label, 'CHF 1')).ok, false);
  assert.equal((await choose(storage, START.label, START.value)).ok, false);
  assert.equal((await choose(storage, PAY.label, SHORT.value, {save: async () => []})).ok, false);
  assert.deepEqual([await now(storage), list(storage)], [before, []]);
});

test('Fill your details asks the same choice once, and its answer closes it', async t => {
  const storage = await saved(t), asked = async () => (await pending(storage)).filter(item => item.details.kind === 'which');
  const [item, ...more] = await asked();
  assert.deepEqual([item.format.options, more.length], [[PAY.value, SHORT.value], 0]);
  assert.equal((await answer(storage, item.key, PAY.value)).ok, true);
  assert.deepEqual([await asked(), openChoices(storage, await now(storage))], [[], []]);
});

test('monthly and yearly pay noted as one fact earlier are no choice, and a pick never takes the monthly line away', async t => {
  const year = {label: 'Salary expectation, US', value: '56000 USD/year', kind: 'salary'}, month = {label: 'Expected salary (in USD, monthly)', value: '5,000'}, other = {label: 'Expected salary (in USD)', value: '64,000'};
  const storage = await saved(t, [year, month, other]);
  noteJoined(storage, month.label, year.label);
  assert.deepEqual(openChoices(storage, [year, month]), []);
  noteJoined(storage, other.label, year.label);
  assert.deepEqual(await choose(storage, year.label, other.value), {ok: true});
  assert.deepEqual(await now(storage), [{...year, value: '64,000 USD'}, month], 'the picked number keeps the currency its question named');
});
