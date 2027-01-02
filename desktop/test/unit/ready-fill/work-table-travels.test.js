// Guard: safety — a form filled on our servers answers permit questions from the same table as the Mac's own fill; a table that does not arrive leaves them to the person.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import * as sections from '../../../lib/profile-sections.js';
import {workTable} from '../../../lib/base-facts.js';
import {facts} from '../../../lib/ready-handlers.js';
import {answerEnv} from '../../../ready-fill/night-ai.mjs';
import {answerForm} from '../../../shared/app-core/extension.js';

test('the table the batch carries is the one the Mac reads', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-travels-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  fs.writeFileSync(storage.path('profile.md'), '# Profile\nNurse, ten years on wards.\n');   // with no Profile nothing is sent at all
  await sections.save(storage, 'eligibility', [{label: 'Nationality', value: 'Romania'}, {label: 'United Kingdom', value: 'no, needs sponsorship', kind: 'per_country'}]);
  const sent = JSON.parse(JSON.stringify(await facts(storage)));
  assert.equal(typeof sent.work, 'string');
  const own = await workTable(storage);
  assert.ok(own.rows.length > 1);
  assert.deepEqual(answerEnv({facts: sent, jobs: []}).WORK_TABLE, own);
});

test('no table or a broken one is none', () => {
  for (const work of [undefined, '', 'nonsense']) assert.equal(answerEnv({facts: {work}, jobs: []}).WORK_TABLE, null);
});

test('a server fill answers a permit question from the table; an install that sent none leaves it to the person', async () => {
  const field = {field: 'q', label: 'Are you authorised to work in the United Kingdom?', type: 'radio', options: ['Yes', 'No'], required: true};
  const client = {messages: {create: async () => ({stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
    permit_asks: [{field: 'q', asks: 'work_right', countries: ['GB'], searched: false, yes: 'Yes', no: 'No'}],
    answers: [{field: 'q', note: '', value: 'Yes', confidence: 'high', category: 'knockout', use: 'fill', fact: 'work_permit', link_box: 'none', declares: 'none', source: ''}]})}]})}};
  const fill = async work => (await answerForm(answerEnv({facts: {profile: '- Work permit: yes', work}, jobs: []}), {url: 'https://forms.example.test/a', fields: [field]}, client)).answers[0];
  const table = JSON.stringify({nationality: ['RO'], rows: [{codes: ['GB'], status: 'no, needs sponsorship'}]});
  assert.deepEqual([(await fill(table)).value, (await fill(table)).use], ['No', 'fill']);
  for (const none of [undefined, '', 'nonsense']) assert.deepEqual([(await fill(none)).value, (await fill(none)).use], ['', 'kind'], String(none));
});
