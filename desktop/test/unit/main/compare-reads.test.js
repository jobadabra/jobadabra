// What a saved answer or detail changes for the checks already stored (lib/triage-match.js compareReads): the real store, the real answers page and the real kept verdicts; only the AI is played.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {localEnv} from '../../../lib/server-env.js';
import {createStorage} from '../../../lib/storage.js';
import * as questions from '../../../lib/questions.js';
import {compareReads, matchReads, missingOf} from '../../../lib/triage-match.js';
import {answerContext} from '../../../shared/app-core/extension.js';
import {queueMissing} from '../../../lib/queue-job-missing.js';
import * as verdicts from '../../../lib/question-verdicts.js';
import {keyOf} from '../../../renderer/question-filter.js';

const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-compare-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
const PHONES = ['Phone', 'Mobile number', 'Téléphone', 'Telefonnummer'], KEYS = async (_, labels) => Object.fromEntries(labels.map(label => [label, PHONES.includes(label) ? 'phone' : '']));
// The AI of the test: Phone is named only when it is one of the facts it is given, as the real prompt asks.
function ai() {
  const calls = [];
  return {calls, client: {messages: {create: async request => {
    const text = request.messages[0].content, inside = name => JSON.parse(text.split(`<${name}>\n`)[1].split(`\n</${name}>`)[0]), labels = inside('questions'), facts = inside('facts');
    calls.push(labels);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: labels.map(label => ({label, verdict: label.startsWith('Why') ? 'one_job' : 'reusable', covered_by: '', value: '', topic: label.toLowerCase(),
      fact: PHONES.includes(label) && facts.includes('Phone') ? 'Phone' : '', asks: '', country: '', sensitive: false, person_only: false}))})}], usage: {}};
  }}}};
}
const CITY = {label: 'City', value: 'Geneva'}, PHONE = {label: 'Phone', value: '+41 79 000 00 00'};

test('a saved phone number over 50 stored jobs asks the AI only about the phone questions, in one call', async () => {
  const s = fresh(), {calls, client} = ai(), parts = {ai: {client}, answered: [], contactKeys: KEYS};
  const reads = Array.from({length: 50}, (_, at) => ({url: `https://jobs.example/${at}`, questions: [PHONES[at % 4], `Can you work nights at site ${at}?`, ...Array.from({length: 5}, (__, n) => `Why question ${at}-${n}?`)]}));
  const before = await matchReads(s, reads, {...parts, facts: [CITY]});
  const OPEN = at => ({kind: 'answer', label: `Can you work nights at site ${at}?`, asked: `Can you work nights at site ${at}?`});
  assert.deepEqual(before[reads[0].url].missing, [{kind: 'detail', label: 'Phone', asked: 'Phone'}, OPEN(0)]);
  calls.length = 0;
  const after = await compareReads(s, reads, {...parts, facts: [CITY, PHONE]});
  assert.deepEqual(calls.map(labels => [...labels].sort()), [[...PHONES].sort()]);
  for (const [at, {url}] of reads.entries()) assert.deepEqual(after[url], {missing: [OPEN(at)], unjudged: 0, unnamed: 0}, 'the phone is settled, the other open question stays as it was');
  calls.length = 0;
  await compareReads(s, reads, {...parts, facts: [CITY, PHONE]});
  assert.equal(calls.length, 0, 'the next save asks nothing again');
});

test('an answer typed in the queue covers the same question of every stored job, with no AI call for it', async () => {
  const s = fresh(), {calls, client} = ai(), parts = {ai: {client}, facts: [CITY], contactKeys: KEYS}, ASKED = 'Do you have a driving licence?';
  const reads = ['a', 'b', 'c'].map(name => ({url: `https://jobs.example/${name}`, questions: name === 'c' ? [ASKED, 'Can you work nights?'] : [ASKED]}));
  const first = await matchReads(s, reads, parts);
  await queueMissing(s, {url: reads[0].url, company: 'Acme'}, {check: async () => ({questions: reads[0].questions, match: first[reads[0].url]}), questions, verdicts});
  const [open] = await questions.list(s);
  assert.equal((await questions.answerAll(s, [open.key], 'Yes, category B')).ok, true);
  calls.length = 0;
  const after = await compareReads(s, reads, parts);
  assert.deepEqual(calls, [['Can you work nights?']], 'only the question still open: the new answer may cover it');
  assert.deepEqual(reads.map(({url}) => after[url].missing.map(item => item.label)), [[], [], ['Can you work nights?']]);
});

// The same question in other words (lib/question-verdicts.js ensure asks the open ones again when the saved answers changed): the comparison has to hand it those questions.
test('a new saved answer sends the open questions to the AI once more, with their details unchanged, and only once', async () => {
  const s = fresh(), {calls, client} = ai(), parts = {ai: {client}, facts: [CITY], contactKeys: KEYS};
  const reads = [{url: 'a', questions: ['When can you start?', 'Why us?']}, {url: 'b', questions: ['Can you work nights?']}];
  await matchReads(s, reads, {...parts, answered: []});
  calls.length = 0;
  const answered = [{question: 'Notice period', answer: 'Two months'}];
  await compareReads(s, reads, {...parts, answered});
  assert.deepEqual(calls.map(labels => [...labels].sort()), [['Can you work nights?', 'When can you start?']]);
  await compareReads(s, reads, {...parts, answered});
  assert.equal(calls.length, 1, 'the next comparison asks nothing again');
});

// Why (13 Dec 2026): what `remember` writes is a line, which every reader of the saved answers took for guidance: the AI was never told of it, and never asked again.
test('an answer the app saved settles the same question in other words on 50 stored jobs, in at most two AI calls', async () => {
  const s = fresh(), calls = [], START = 'When can you start?', SAVED = 'What is your notice period?';
  const client = {messages: {create: async request => {
    const text = request.messages[0].content, inside = name => JSON.parse(text.split(`<${name}>\n`)[1].split(`\n</${name}>`)[0]), labels = inside('questions'), saved = inside('saved_answers').map(each => each.question);
    calls.push(labels);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: labels.map(label => ({label, verdict: 'reusable', covered_by: label === START && saved.includes(SAVED) ? SAVED : '', value: 'Two months', topic: label.toLowerCase(),
      fact: '', asks: '', country: '', sensitive: false, person_only: false}))})}], usage: {}};
  }}};
  const parts = {ai: {client}, facts: [CITY], contactKeys: KEYS}, reads = Array.from({length: 50}, (_, at) => ({url: `https://jobs.example/${at}`, questions: [START, `Can you work nights at site ${at}?`]}));
  assert.equal((await matchReads(s, reads, parts))[reads[0].url].missing.length, 2);
  calls.length = 0;
  await questions.remember(s, SAVED, 'Two months');
  const after = await compareReads(s, reads, parts);
  assert.ok(calls.length >= 1 && calls.length <= 2, `${calls.length} calls`);
  for (const [at, {url}] of reads.entries()) assert.deepEqual(after[url].missing.map(item => item.label), [`Can you work nights at site ${at}?`]);
});

// Coordinator, 13 Dec 2026: the saved words settle a reusable question only; an answer given to another employer never settles this one's. Owner, 18 Dec 2026 ("Yes, your saved
// answer counts"): a sensitive one the person answered themselves is settled too; an own-words consent or in-person one still is not.
test('the same words on the answers page settle a reusable question only: one employer\'s, unjudged, person-only and still open ones stay as they were', async () => {
  const s = fresh(), parts = {ai: {}, facts: [CITY], contactKeys: KEYS}, one = async (question, verdict, saved = true) => {
    s.saveSettings({questionVerdicts: verdict ? {[keyOf(question)]: {covered_by: '', question, v: 8, sig: 'City', sensitive: false, person_only: false, ...verdict}} : {}});
    const held = saved && await questions.answeredKeys(s);
    if (held) assert.ok(held.has(keyOf(question)), `${question}: the line is there`);
    const reads = [{url: 'u', questions: [question]}];
    const compared = (await compareReads(s, reads, parts)).u;
    assert.deepEqual((await matchReads(s, reads, parts)).u, compared, 'a fresh check says the same');
    return compared;
  };
  const LICENCE = 'Do you have a driving licence?', WHY = 'Why do you want to work here?', HEALTH = 'Do you have a disability?', TRUE = 'I confirm I wrote this myself', NEW = 'Do you own a car?', OPEN = 'Can you work nights?';
  for (const question of [LICENCE, WHY, HEALTH, TRUE, NEW]) await questions.remember(s, question, 'Yes');
  const blocks = label => ({missing: [{kind: 'answer', label, asked: label}], unjudged: 0, unnamed: 0});
  assert.deepEqual(await one(LICENCE, {reuse: 'reusable'}), {missing: [], unjudged: 0, unnamed: 0});
  assert.deepEqual(await one(HEALTH, {reuse: 'reusable', sensitive: true}), {missing: [], unjudged: 0, unnamed: 0}, 'the person\'s own saved answer covers a sensitive question');
  assert.deepEqual(await one(TRUE, {reuse: 'reusable', person_only: true}), blocks(TRUE));
  assert.deepEqual(await one(WHY, {reuse: 'one_job', person_only: true}), {...blocks(WHY), missing: [{...blocks(WHY).missing[0], formOnly: true}]}, 'still open, and marked as its form\'s own (A61)');
  assert.deepEqual(await one(NEW, null), {missing: [], unjudged: 1, unnamed: 0}, 'never judged: still not compared');
  await queueMissing(s, {url: 'u', company: 'Acme'}, {check: async () => ({questions: [OPEN], match: blocks(OPEN)}), questions, verdicts: {...verdicts, cached: () => ({[keyOf(OPEN)]: {reuse: 'reusable', covered_by: '', question: OPEN}})}});
  assert.deepEqual(await one(OPEN, {reuse: 'reusable'}, false), blocks(OPEN));
});

test('a motivation is one employer\'s: a saved answer in the same words changes nothing about it', async () => {
  const WHY = 'Why do you want to work here?', verdict = {[keyOf(WHY)]: {reuse: 'one_job', covered_by: ''}};
  assert.deepEqual(missingOf([WHY], verdict, [], undefined, new Set([keyOf(WHY)])), missingOf([WHY], verdict, [], undefined, new Set()));
});

test('what counts as saved is what the fill reads: the same line, word for word, is in the text its AI answers from', async () => {
  const s = fresh(), ASKED = 'Do you have a driving licence?';
  await questions.remember(s, ASKED, 'Yes, category B');
  const held = await questions.answeredKeys(s), {standard} = await answerContext(localEnv(s), 'https://jobs.example/a');
  assert.ok(held.has(keyOf(ASKED)));
  assert.ok(standard.includes(`${ASKED}: Yes, category B`), standard);
  for (const key of held) assert.ok(standard.split('\n').some(line => keyOf(line).includes(key)), key);
});
