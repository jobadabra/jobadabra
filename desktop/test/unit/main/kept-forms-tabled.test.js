// Guard: money, data — a restored form asks the AI nothing for a permit answer the person's work table already gave in this very form, and brings it back as it was.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {recheckKept} from '../../../../app-core/src/kept-recheck.js';

const JOB = 'https://jobs.example.test/role-1', PAGE = 'https://jobs.example.test/apply/1', TAB = `${PAGE}#jobpilotto-fill=s1`;
const LABEL = 'Will you need visa sponsorship?';
const FIELD = {field: 'visa', label: LABEL, type: 'radio', options: ['Yes', 'No']};
const snapshot = {fields: [{id: 'visa', name: 'visa', label: LABEL, type: 'radio', value: true, shown: 'No', ours: true, declares: 'settled'}]};

/** A form kept with "No" in its box, after a first fill that noted `answer` for the question. -> the restore's {answers, rest} as the answer route checks it. */
function restored(answer) {
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'tabled-')), {permit: label => label === LABEL});
  kept.noteAsked(TAB, {asked: [{field: 'visa', label: LABEL, answer}], facts: []}, JOB);
  kept.save('s1', JOB, {url: PAGE, snapshot});
  return recheckKept(kept.answersFor(TAB, [FIELD], JOB), [FIELD], true);
}
const tabled = {field: 'visa', value: 'No', use: 'fill', fact: 'sponsorship', declares: 'settled', computed: 'work_table', category: 'knockout'};

test('A265: a permit answer the work table gave in this form comes back after a restart with no new AI call', () => {
  const found = restored(tabled);
  assert.deepEqual(found.rest, []);
  assert.deepEqual(found.answers.map(({field, value, use}) => ({field, value, use})), [{field: 'visa', value: 'No', use: 'fill'}]);
});

test('A265: a permit answer the table did not give, or another value than the table gave, is still worked out again', () => {
  for (const answer of [{...tabled, computed: undefined}, {...tabled, value: 'Yes'}]) assert.deepEqual(restored(answer).rest.map(each => each.field), ['visa']);
});
