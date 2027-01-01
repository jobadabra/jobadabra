// The Jobs list, its search box and the iPhone's jobs say the employer's real name where the engine gave one; the stored name stays as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rowModel} from '../../../renderer/job-row-model.js';
import {phoneLists} from '../../../lib/phone-lists.js';
import {applicationRows} from '../../../renderer/phone-view.js';
import {matches} from '../../../renderer/filter.js';

const job = {company: 'Ably30', company_shown: 'Ably (UK)', title: 'Engineer', location: 'London', url: 'https://example.test/1', code: 'a1', status: 'saved', fit: 80};

test('the list row shows the real name, and the code where there is none', () => {
  assert.equal(rowModel(job).who.name, 'Ably (UK)');
  assert.equal(rowModel({...job, company_shown: undefined}).who.name, 'Ably30');
});

test('the iPhone copy carries the shown name', () => {
  const copy = phoneLists({jobs: [job], applying: []});
  assert.equal(copy.jobs[0].company, 'Ably (UK)');
});

test('the iPhone Applying rows say the same name as its Jobs', () => {
  const none = () => null;
  const rows = applicationRows({jobs: [job], sent: [job], waiting: [{code: 'a1', key: job.url, title: 'Engineer', company: 'Ably30', step: []}], stageOf: none, stepAt: none, sectionOf: () => '', buttonOf: () => ''});
  assert.deepEqual(rows.map(row => row.company), ['Ably (UK)', 'Ably (UK)']);
});

test('search finds either name, and a company with its place as before', () => {
  assert.ok(matches(job, 'ably30 london') && matches(job, 'ably (uk)'));
  assert.ok(matches({...job, company_shown: undefined}, 'ably30 london'));
});
