// Owner, 23 Dec 2026 ("asked once, saved and reused, visible and changeable in Profile"), registered by journeys.test.js: a person answers an office-days question in the app,
// the next form gets it from Your details, and a change made there counts from the next fill. Fictional form and person, a stand-in AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {keepAnswer} from '../lib/answer-keeping.js';
import * as declarations from '../lib/declarations.js';
import * as sections from '../lib/profile-sections.js';
import {keyOf} from '../renderer/question-filter.js';
import {createStorage} from '../lib/storage.js';
import {openStore} from '../lib/store/index.js';
import {handleExtension} from '../shared/app-core/extension.js';
import {agreeing} from '../../app-core/test/helpers/knockout-agrees.js';

const PAGE = 'https://forms.example.test/apply';
const FIELD = {field: 'office', label: 'Can you work from our London office 3 days a week?', type: 'radio', options: ['Yes', 'No'], required: true};
const reply = data => ({stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify(data)}]});

test('scenario: an office-days answer given once reaches the next form, and a change in Your details counts from the next fill', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-declared-journey-')), {encrypt: v => v, decrypt: v => v});
  // The app's own verdict on the question, as its lists judge it: this job's kind of question, nothing private.
  storage.saveSettings({store: 'sqlite', questionVerdicts: {[keyOf(FIELD.label)]: {reuse: 'one_job', sensitive: false, person_only: false}}});
  const judge = {messages: {create: async () => reply({kind: 'office_days', label: 'Office 3 days a week, London', value: 'Yes'})}};
  const kept = await keepAnswer(storage, FIELD.label, 'Yes', '', {remember: async () => ({ok: false}), forms: {answerMine: () => false}, log: () => {},
    declare: (where, asked, said) => declarations.remember(where, asked, said, {ai: {client: judge}})});
  assert.deepEqual(kept, {ok: true, saved: true});

  // The next form: what the app sends with it is the Profile's text, and the answer quotes the kept line.
  const fill = async () => {
    const profile = (await openStore(storage).page('profile').blocks()).map(block => block.text).join('\n');
    const line = profile.split('\n').find(each => each.includes('Office 3 days a week, London')) || '';
    const value = line.includes(': Yes') ? 'Yes' : 'No';
    const aiClient = agreeing(async () => reply({answers: [{field: 'office', value, use: 'fill', confidence: 'high', note: '', category: 'office_commitment', fact: 'office_commitment', link_box: 'none', declares: 'none', source: line}]}));
    const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: profile, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: {findJob: async () => null},
      onAnswerCall: call => declarations.noteUse(storage, call.url, call.answers)};
    const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url: PAGE, fields: [FIELD]})}), env);
    const [answer] = (await response.json()).answers;
    return {line, typed: answer.use === 'fill' ? answer.value : ''};
  };
  const used = async () => declarations.withUses(storage, await sections.read(storage)).declarations[0].used;

  const first = await fill();
  assert.equal(first.typed, 'Yes');
  assert.equal(await used(), 1);

  const [line] = (await sections.read(storage)).declarations;
  await sections.save(storage, 'declarations', [{...line, value: 'No'}]);
  assert.equal((await fill()).typed, 'No');
  fs.rmSync(storage.dir, {recursive: true, force: true});
});
