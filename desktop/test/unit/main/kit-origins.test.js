// What a kit's answers rested on (lib/answer-chain.js kitsFile/takeKits): from the engine's private file into the job's record, joined to the fill that types them, and gone with the job.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chainCounts, countsOf, createAnswerChains} from '../../../lib/answer-chain.js';
import {exported} from '../../../lib/reset.js';

const JOB = 'https://jobs.example.com/acme/1', LINE = 'Notice period: 2 months';
const KIT = {url: JOB, model: 'm-1', prompt: 'abcd1234', answers: [{field: 'q1', question: 'Notice period', answer: '2 months', fact: 'notice_period', quote: LINE}, {field: 'q2', question: 'Why us?', answer: 'The work.', fact: 'none', quote: ''},
  {field: 'q3', question: 'Passport number', answer: 'X1234567', fact: 'other_saved', quote: 'Passport number: X1234567'}]};
const typed = (value, field = 'q1', question = 'Notice period') => ({field, question, type: 'text', looked: [{place: 'kit', result: 'found', value}], won: {place: 'kit', value}, outcome: 'filled', wrote: value, kept: value});
function rig(t, lines = [JSON.stringify(KIT)]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-origins-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const chains = createAnswerChains(path.join(dir, 'answer-chains')), file = chains.kitsFile('run1');
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  return {dir, chains, file};
}

test('a finished run\'s kit is kept with its job, its file goes, and a secret keeps no value', t => {
  const {chains, file} = rig(t, [JSON.stringify(KIT), '{"url": "https://jobs.exa']);
  assert.equal(chains.takeKits(file), 1);
  assert.equal(fs.existsSync(file), false);
  assert.equal(chains.read(JOB).kit.answers[0].quote, LINE);
  assert.ok(!JSON.stringify(chains.read(JOB)).includes('X1234567'));
});

test('the fill that types a kit answer shows the fact, the line and the model; an answer of another kit does not', t => {
  const {chains, file} = rig(t);
  chains.takeKits(file);
  chains.note(JOB, [typed('2 months'), typed('The work.', 'q2', 'Why us?')]);
  const [notice, why] = Object.values(chains.read(JOB).fields);
  assert.deepEqual([notice.won.fact, notice.won.quote, notice.won.model, notice.looked[0].prompt], ['notice_period', LINE, 'm-1', 'abcd1234']);
  assert.equal(why.won.note, 'nothing saved states it: the AI drafted it');
  chains.note(JOB, [typed('3 months')]);
  assert.equal(Object.values(chains.read(JOB).fields).find(each => each.field === 'q1').won.fact, undefined);
  chains.sent(JOB, [{label: 'Notice period', value: '1 month'}]);
  assert.ok(chains.read(JOB).kit, 'a fill and a Send keep the kit');
});

test('a question hidden on the page keeps no line of the kit either', t => {
  const {chains, file} = rig(t);
  chains.takeKits(file);
  chains.note(JOB, [typed('2 months')], {hidden: ['Notice period']});
  assert.ok(!JSON.stringify(chains.read(JOB).fields).includes('2 months'));
});

test('a kit alone is no fill: its counts are not known, never 0', t => {
  const {dir, chains, file} = rig(t);
  chains.takeKits(file);
  assert.equal(chainCounts({path: name => path.join(dir, name)}, JOB), null);
});

test('a file left by a run the app did not see end is taken at the next start, never exported, and goes with "clear all"', t => {
  const {dir, chains, file} = rig(t);
  assert.ok(!exported(dir).some(name => name.includes('answer-chains')));
  chains.sweep();
  assert.ok(chains.read(JOB).kit && !fs.existsSync(file));
  chains.forget(JOB);
  assert.equal(chains.read(JOB), null);
  fs.writeFileSync(chains.kitsFile('run2'), JSON.stringify(KIT));
  chains.forgetAll();
  assert.deepEqual(fs.readdirSync(path.join(dir, 'answer-chains')), []);
});

test('a kit answer held back for a passed start date is counted under its reason', () => {
  assert.deepEqual(countsOf({fields: {a: {looked: [], stopped: ['old_date']}}}).held, {old_date: 1});
  const chains = createAnswerChains(fs.mkdtempSync(path.join(os.tmpdir(), 'kit-origins-held-')));
  chains.note(JOB, [{question: 'Start date', looked: [{place: 'kit', result: 'rejected', reason: 'old_date'}], outcome: 'left'}]);
  assert.deepEqual(countsOf(chains.read(JOB)).held, {old_date: 1});
});
