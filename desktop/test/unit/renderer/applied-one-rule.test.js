// One rule for Applied (owner, 8 Dec 2026: "Fix the data (Recommended)"): the Jobs Applied card counts the rows the engine sends for the shared
// store (tests/fixtures/applied_count.json, pinned by tests/unit/stores/test_applied_one_rule.py) as the same number the Focus funnel shows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {isSent} from '../../../renderer/jobs-view.js';

const TABLE = JSON.parse(fs.readFileSync(new URL('../../../../tests/fixtures/applied_count.json', import.meta.url), 'utf8'));

test('the Jobs Applied card counts what the funnel counts for the same rows', () => {
  assert.equal(TABLE.jobs.filter(isSent).length, TABLE.applied);
  // An Origin left empty is read from the first contact: a recruiter's message first, no Applied on, is not one you sent.
  assert.equal(isSent(TABLE.jobs.find(job => job.url.endsWith('/first-contact-lead'))), false);
});
