// A240 (23 Dec 2026), registered by journeys.test.js: an earlier fill typed a guessed age; after a restart the kept form is read back through the app's own answer route, and the
// guess does not come back, while the saved answer does. Fictional form and person, a stand-in AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../lib/kept-forms.js';
import {handleExtension} from '../shared/app-core/extension.js';

const PAGE = 'https://forms.example.test/apply', JOB = 'https://jobs.example.test/1', TAB = `${PAGE}#jobpilotto-fill=s1`;
const FIELDS = [{field: 'age', label: 'What is your age?', type: 'radio', options: ['20-29', '30-39', 'Prefer not to say']}, {field: 'gender', label: 'Gender', type: 'radio', options: ['Man', 'Woman']}];
const answer = (field, value) => ({field, value, use: 'fill', confidence: 'high', note: '', category: 'demographic', fact: 'none', link_box: 'none', declares: 'none', source: ''});

test('scenario: a guessed age kept from an earlier fill is not typed again after a restart, the saved gender is', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-trait-'));
  createKeptForms(folder).save('s1', JOB, {url: PAGE, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: []}});
  createKeptForms(folder).noteAsked(TAB, {asked: FIELDS.map(({field, label}) => ({field, label, answer: answer(field, field === 'age' ? '30-39' : 'Woman')})), facts: []}, JOB);
  const kept = createKeptForms(folder);
  const aiClient = {messages: {create: async request => {
    const verdicts = JSON.parse(request.messages[0].content).answers.map(each => ({id: each.id, personal: true, line: each.question === 'Gender' ? 'Gender: Woman' : '', says: each.question === 'Gender' ? 'saved' : 'neither'}));
    return {stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({verdicts})}]};
  }}};
  const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: 'Gender: Woman', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: {findJob: async () => null},
    nightAnswers: (page, fields) => kept.answersFor(page, fields, JOB), onAsked: () => {}};
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url: TAB, fields: FIELDS})}), env);
  const typed = Object.fromEntries((await response.json()).answers.filter(each => each.use === 'fill' && each.value).map(each => [each.field, each.value]));
  assert.deepEqual(typed, {gender: 'Woman'});
  fs.rmSync(folder, {recursive: true, force: true});
});
