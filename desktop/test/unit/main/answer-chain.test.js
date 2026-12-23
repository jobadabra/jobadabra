// The chain of each answer (lib/answer-chain.js): the first source stays through refills, a change by the person is linked, secrets lose their value, and it ends with its job or its age.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {KEEP_DAYS, MAX_JOBS, chainCounts, createAnswerChains} from '../../../lib/answer-chain.js';

const JOB = 'https://jobs.example.com/acme/1', DAY = 24 * 60 * 60 * 1000;
const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-')); t.after(() => fs.rmSync(dir, {recursive: true, force: true})); return dir; };
const kit = (value, more = {}) => ({question: 'Day rate', field: 'rate', type: 'text', required: true, looked: [{place: 'kit', result: 'found', value}], won: {place: 'kit', value}, outcome: 'filled', wrote: value, kept: value, ...more});
const only = chains => Object.values(chains.read(JOB).fields)[0];

test('a refill keeps the first source and says it was filled again', t => {
  let at = Date.parse('2026-12-23T10:00:00Z');
  const chains = createAnswerChains(folder(t), {now: () => at});
  chains.note(JOB, [kit('500')]);
  at += DAY;
  chains.note(JOB, [kit('500', {looked: [{place: 'the earlier fill', result: 'found', value: '500'}], won: {place: 'the earlier fill', value: '500'}})]);
  assert.equal(only(chains).won.place, 'kit');
  assert.deepEqual(only(chains).refilled, {times: 1, at});
  assert.equal(only(chains).corrected, undefined);
});

test('a new source on a refill takes the place of the old one, which is kept', t => {
  const chains = createAnswerChains(folder(t));
  chains.note(JOB, [kit('500')]);
  chains.note(JOB, [kit('650', {looked: [{place: 'AI', result: 'found', value: '650', fact: 'salary'}], won: {place: 'AI', value: '650', fact: 'salary'}})]);
  assert.deepEqual([only(chains).won.place, only(chains).won.fact, only(chains).past.map(each => [each.place, each.value])], ['AI', 'salary', [['kit', '500']]]);
});

test('what the person changed is linked: at Send, on a refill, and when they cleared it', t => {
  const dir = folder(t), storage = {path: name => path.join(dir, name)}, chains = createAnswerChains(path.join(dir, 'answer-chains'));
  chains.note(JOB, [kit('500')]);
  chains.sent(JOB, [{label: 'Day rate', value: '700'}]);
  assert.equal(only(chains).corrected.value, '700');
  assert.deepEqual(chainCounts(storage, JOB), {filled: 1, corrected: 1, held: {}});
  chains.forget(JOB); chains.note(JOB, [kit('500')]);
  chains.note(JOB, [kit('800', {won: {place: 'you', value: '800'}})]);
  assert.equal(only(chains).corrected.value, '800');
  assert.deepEqual(chainCounts(storage, JOB), {filled: 1, corrected: 1, held: {}});
  chains.forget(JOB); chains.note(JOB, [kit('500')]);
  chains.note(JOB, [{question: 'Day rate', looked: [{place: 'you', result: 'rejected', reason: 'cleared'}], outcome: 'left'}]);
  assert.equal(only(chains).corrected.value, '');
});

test('the same value, a box not read and the person\'s own answer are no correction', t => {
  const chains = createAnswerChains(folder(t));
  chains.note(JOB, [kit('500')]);
  chains.sent(JOB, [{label: 'Day rate', value: ' 500 '}]);
  chains.sent(JOB, [{label: 'Another box', value: 'x'}]);
  assert.equal(only(chains).corrected, undefined);
  chains.forget(JOB); chains.note(JOB, [kit('500', {won: {place: 'you', value: '500'}})]);
  chains.sent(JOB, [{label: 'Day rate', value: '900'}]);
  assert.equal(only(chains).corrected, undefined);
});

test('a value we stopped is counted once by its fixed reason; an unknown job is null, never 0', t => {
  const dir = folder(t), storage = {path: name => path.join(dir, name)}, chains = createAnswerChains(path.join(dir, 'answer-chains'));
  const held = {question: 'Day rate', looked: [{place: 'kit', result: 'rejected', reason: 'our_mark'}], outcome: 'left', reason: 'no answer'};
  chains.note(JOB, [held]); chains.note(JOB, [held]);
  assert.deepEqual(chainCounts(storage, JOB), {filled: 0, corrected: 0, held: {our_mark: 1}});
  assert.equal(chainCounts(storage, 'https://jobs.example.com/acme/2'), null);
});

test('a secret and a field named private keep their steps and no value', t => {
  const chains = createAnswerChains(folder(t));
  chains.note(JOB, [kit('hunter2', {question: 'Password'}), kit('X1234567', {question: 'Document'})], {hidden: ['Document']});
  const text = JSON.stringify(chains.read(JOB));
  assert.ok(!/hunter2|X1234567/.test(text), text);
  assert.equal(Object.values(chains.read(JOB).fields)[1].won.place, 'kit');
});

test('two boxes with one question stay two', t => {
  const chains = createAnswerChains(folder(t));
  chains.note(JOB, [kit('500'), kit('600')]);
  assert.deepEqual(Object.values(chains.read(JOB).fields).map(each => each.kept), ['500', '600']);
});

test('it ends with its age and its number, and only this account reads it', t => {
  let at = Date.parse('2026-12-23T10:00:00Z');
  const dir = folder(t), chains = createAnswerChains(dir, {now: () => at});
  chains.note(JOB, [kit('500')]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, fs.readdirSync(dir)[0])).mode & 0o777, 0o600);
  at += KEEP_DAYS * DAY;
  assert.equal(chains.read(JOB), null);
  assert.equal(chains.sweep(), 1);
  for (let i = 0; i <= MAX_JOBS; i += 1) { at += 1; chains.note(`https://jobs.example.com/many/${i}`, [kit('1')]); }
  assert.equal(chains.sweep(), 1);
  assert.equal(chains.read('https://jobs.example.com/many/0'), null);
});
