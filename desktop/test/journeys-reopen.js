// J31: reopen a closed form with no browser tab, then retry after the extension can acknowledge it; never report dispatch alone as success.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createKeptForms} from '../lib/kept-forms.js';
import {handleExtension} from '../shared/app-core/extension.js';
import {withQuote} from '../../extension/answer-chain.js';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {registerSessionHandlers} from '../lib/session-handlers.js';

test('J31: an unconfirmed reopen fails, then a confirmed retry succeeds for the same session', async () => {
  terminals._reset();
  const {id} = terminals.startForm({id: 'reopen-j31', url: 'https://jobs.example.test/role', company: 'Fictional employer'});
  const handles = new Map();
  let bound = '', acknowledge = false, launches = 0;
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, appLog: () => {}, storage: {},
    getWindow: () => null, here: '', DEMO: false, dialog: {}, nativeImage: {}, pipeline: {}, server: {},
    apply: {openOne: () => { launches++; if (acknowledge) bound = 'new-tab'; return {ok: true}; }},
    review: {tabOf: () => bound, forget: () => {}, allStates: () => []}, focusTab: async () => 'none',
    verifyOpenedTab: true, pause: async () => {}});
  const press = () => handles.get('sessionReopen')({}, id, false);
  const failed = await press();
  assert.equal(failed.ok, false, 'URL dispatch with no form tab must not produce the success toast');
  assert.match(failed.error, /Chrome.*extension/i);
  acknowledge = true;
  assert.deepEqual(await press(), {ok: true, reset: false});
  assert.equal(launches, 2, 'failure keeps immediate retry available');
  assert.equal(terminals.get(id).id, id, 'the same application session is retained');
});

test('A265: after a restart the form is filled from its saved answers, a permit one from the table too, with no AI call, and named so', async () => {
  const JOB = 'https://jobs.example.test/role', PAGE = 'https://jobs.example.test/apply', TAB = `${PAGE}#jobpilotto-fill=s1`, LABEL = 'Will you need visa sponsorship?';
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-reopen-')), {permit: label => label === LABEL});
  const fields = [{field: 'first', label: 'First name', type: 'text'}, {field: 'visa', label: LABEL, type: 'radio', options: ['Yes', 'No']}];
  kept.noteAsked(TAB, {asked: [{field: 'visa', label: LABEL, answer: {field: 'visa', value: 'No', use: 'fill', fact: 'sponsorship', declares: 'settled', computed: 'work_table', category: 'knockout'}}], facts: []}, JOB);
  kept.save('s1', JOB, {url: PAGE, snapshot: {fields: [{id: 'first', type: 'text', label: 'First name', value: 'Ada', ours: true, declares: 'settled'},
    {id: 'visa', name: 'visa', type: 'radio', label: LABEL, value: true, shown: 'No', ours: true, declares: 'settled'}]}});
  const calls = [];
  const env = {EXTENSION_TOKEN: 'fictional', PROFILE_TEXT: 'Name: Ada', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: {findJob: async () => null},
    aiClient: {messages: {create: async () => { calls.push(1); throw new Error('no AI after a restart'); }}}, nightAnswers: (url, asked) => kept.answersFor(url, asked, JOB)};
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'},
    body: JSON.stringify({url: TAB, fields, page_text: ''})}), env);
  const body = await response.json();
  assert.equal(calls.length, 0);
  assert.deepEqual(body.answers.map(answer => [answer.field, answer.value, withQuote(answer, body.kept_fields).source]), [['first', 'Ada', 'the earlier fill'], ['visa', 'No', 'the earlier fill']]);
});
