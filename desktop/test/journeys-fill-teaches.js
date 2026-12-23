// A254 (23 Dec 2026), registered by journeys.test.js: 133 AI answer calls in the app's logs and no learning from any fill. Fictional form, a stand-in AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as learnings from '../lib/learnings.js';
import {createStorage} from '../lib/storage.js';
import {openStore} from '../lib/store/index.js';
import {AI, run} from './helpers/fill-tab.js';

// A254 (23 Dec 2026): the AI's answers come in a second pass, and only the first pass's went into the run record, so a fill never taught anything.
test('scenario: a Background fill with no kit teaches what the AI answered in its second pass', async () => {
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
  assert.equal(learnt?.counts.added, 1);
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
