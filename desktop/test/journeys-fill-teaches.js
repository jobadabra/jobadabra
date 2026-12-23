// A254 (23 Dec 2026), registered by journeys.test.js: 133 AI answer calls in the app's logs and no learning from any fill. Fictional form, a stand-in AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {recorded, withQuote} from '../../extension/answer-chain.js';
import {judgeWaiting} from '../lib/learn-later.js';
import {save} from '../lib/learned.js';
import * as learnings from '../lib/learnings.js';
import {createStorage} from '../lib/storage.js';
import {openStore} from '../lib/store/index.js';
import * as waiting from '../lib/waiting-answers.js';
import {AI, run} from './helpers/fill-tab.js';

// A254 (23 Dec 2026): the AI's answers come in a second pass, and only the first pass's went into the run record, so a fill never taught anything.
test('scenario: a Background fill with no kit asks the person about what the AI concluded in its second pass, and saves no record of its own', async () => {
  const ai = {...AI, answers: [{field: 'q', value: 'Go', confidence: 'high', source: ''}, {field: 'p', value: 'Yes', confidence: 'high', source: ''}]};
  const got = await run({}, {ai, form: [{field: 'q', label: 'Main programming language', type: 'text', required: true}, {field: 'p', label: 'A private question', type: 'text', required: true}],
    trace: ['Main programming language', 'A private question'].map(label => ({label, outcome: 'filled', source: 'Claude (on the page)'}))});
  assert.ifError(got.error);
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-fill-learns-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  const asked = [];
  const client = {messages: {create: async request => { asked.push(request.messages[0].content);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: [{label: 'Main programming language', verdict: 'new', topic: '', question: 'Main programming language?', answer: 'Go'}]})}]}; }}};
  const learnt = await learnings.learn(storage, {answers: learnings.fromFill({...got.run, private: ['A private question']}), client});
  assert.equal(learnt?.counts.asked, 1);
  assert.equal(learnt.counts.added, 0);
  assert.match(await openStore(storage).page('answers').text(), /Main programming language: Go \(guess\)/);
  assert.doesNotMatch(asked[0], /A private question/, 'a field the fill marked private is never sent to be learned');
});

// Owner, 23 Dec 2026 ("no confusing/duplicate/overlapping records"): the AI answered a form otherwise than the person had confirmed, and their line became "Yes (two answers: No)" for every later form.
test('scenario: a fill whose AI contradicts a confirmed answer leaves it as the person said it for the next form', async () => {
  const label = 'Are you willing to travel?';
  const got = await run({}, {ai: {...AI, answers: [{field: 'q', value: 'No', confidence: 'low', source: ''}]}, form: [{field: 'q', label, type: 'text', required: true}],
    trace: [{label, outcome: 'filled', source: 'Claude (on the page)'}]});
  assert.ifError(got.error);
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-fill-keeps-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  const page = openStore(storage).page('answers');
  await page.write('## Common questions\n- Willing to travel: Yes, up to 20%\n');
  const before = await page.text(), answers = learnings.fromFill(got.run);
  assert.deepEqual(answers.map(each => each.value), ['No'], 'the fill did give the other answer (test setup)');
  const client = {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: [{label, verdict: 'conflicts', topic: 'Willing to travel', question: '', answer: '', key: ''}]})}]})}};
  await learnings.learn(storage, {answers, client});
  assert.equal(await page.text(), before);
});

// Review of #5306 (23 Dec 2026): the AI judged the answer but the page would not take it, so it was asked about again every half hour, for ever, on the person's AI credit.
test('scenario: an answer typed at Submit whose line changes each time it is written is kept, and the AI is asked about it a few times only', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-typed-waits-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  const page = openStore(storage).page('answers'), edit = n => page.write(`## Common questions\n- Willing to travel: No, version ${n}\n`);
  await edit(0);
  let asked = 0;
  const client = {messages: {create: async request => {
    if (!String(request.messages[0].content).includes('<answers>')) return {content: [{type: 'text', text: '{}'}]};
    await edit(++asked);   // the person edits the same line while the AI thinks
    return {content: [{type: 'text', text: JSON.stringify({verdicts: [{label: 'Travel share', verdict: 'extends', topic: 'Willing to travel', question: '', answer: 'Yes, up to 50%', key: ''}]})}]};
  }}};
  const said = await save(storage, {job: 'https://jobs.example.test/1', items: [{label: 'Travel share', value: 'Up to 50%'}]}, {client});
  assert.equal(said.ok, true, 'the Save at Submit succeeds');
  for (let round = 0; round < waiting.MAX_TRIES + 3; round++) await judgeWaiting(storage, {client});
  assert.equal(asked, waiting.MAX_TRIES);
  assert.deepEqual(waiting.list(storage).map(each => each.value), ['Up to 50%'], 'their words are kept');
});

// Seen live on 0.9.105 (23 Dec 2026): after a restart six kept forms were filled again, and the answers put back were judged as new ones.
test('scenario: a kept form filled again after a restart teaches nothing and asks the AI nothing; a question new to it still does', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-refill-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  let asked = [];
  const client = {messages: {create: async request => { asked = JSON.parse(String(request.messages[0].content).split('<answers>\n')[1].split('\n</answers>')[0]).map(each => each.label);
    return {content: [{type: 'text', text: '{"verdicts": []}'}]}; }}};
  const labels = ['Main programming language', 'Largest team led'], run = kept => ({trace: labels.map(label => ({label, outcome: 'filled'})),
    debug: {form: [], answers: labels.map((question, at) => recorded(withQuote({field: `q${at}`, question, value: 'Go', confidence: 'high', use: 'fill', source: ''}, kept)))}});   // as the extension records them; kept: the fields the app gave back
  assert.equal(await learnings.learn(storage, {answers: learnings.fromFill(run(['q0', 'q1'])), client}), null);
  assert.deepEqual(asked, []);
  await learnings.learn(storage, {answers: learnings.fromFill(run(['q0'])), client});
  assert.deepEqual(asked, ['Largest team led']);
});
