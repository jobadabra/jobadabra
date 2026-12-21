// The owner's run of 22 Dec 2026 (A152), registered by journeys.test.js: an answered question was open again after the update restart, because the page renamed its ids at every load and the kept form held one entry per load.
// Now two reads of the same question under new ids keep one entry, the newest, and the person's own answer is never replaced by ours.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../lib/kept-forms.js';

const JOB = 'https://jobs.example.test/role-1', Q = 'How much AI infrastructure experience do you have?';
const radio = (name, value, extra = {}) => ({id: '', name, type: 'radio', label: Q, value: true, shown: value, ...extra});
const read = fields => ({url: 'https://jobs.example.test/apply', storage: {cookies: [], origins: []}, snapshot: {fields, files: []}});

test('scenario: a page that renames its ids at every load leaves one kept answer for the question, the newest', () => {
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'kept-renamed-')));
  kept.save('s1', JOB, read([radio('aa11_879aeb66', 'Used a little')]));
  kept.save('s1', JOB, read([radio('bb22_879aeb66', 'Integrated and supported')]));
  kept.save('s1', JOB, read([radio('cc33_879aeb66', 'Integrated and supported')]));
  const answers = kept.read('s1').answers.filter(each => each.label === Q);
  assert.deepEqual(answers.map(each => each.answer.value), ['Integrated and supported'], 'one entry for the question, not one per load');
});
