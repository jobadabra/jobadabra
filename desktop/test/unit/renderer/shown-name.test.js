// The Jobs list, its search box and the iPhone's jobs say the employer's real name where the engine gave one; the stored name stays as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rowModel} from '../../../renderer/job-row-model.js';
import {phoneLists} from '../../../lib/phone-lists.js';

const job = {company: 'Ably30', company_shown: 'Ably (UK)', title: 'Engineer', location: 'London', url: 'https://example.test/1', code: 'a1', status: 'saved', fit: 80};

test('the list row shows the real name, and the code where there is none', () => {
  assert.equal(rowModel(job).who.name, 'Ably (UK)');
  assert.equal(rowModel({...job, company_shown: undefined}).who.name, 'Ably30');
});

test('the iPhone copy carries the shown name', () => {
  const copy = phoneLists({jobs: [job], applying: []});
  assert.equal(copy.jobs[0].company, 'Ably (UK)');
});
