// The drawer opens once after setup on the first missing fact, never when nothing is missing and never twice (owner, 18 Oct 2026: "be proactive").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {firstMissing, openAfterSearch} from '../../../renderer/pages/missing-facts-open.js';

test('the first missing fact of the queue is the one that opens', () => {
  const list = [{key: 'a', details: {kind: 'open'}}, {key: 'b', details: {kind: 'missing'}}, {key: 'c', details: {kind: 'missing'}}, {key: 'form'}];
  assert.equal(firstMissing(list).key, 'b');
  assert.equal(firstMissing([{key: 'form'}, {key: 'a', details: {kind: 'which'}}]), undefined);
  assert.equal(firstMissing(null), undefined);
});

// A new person's first minutes: jobs first, questions after, one at a time.
test('after setup nothing is asked until the first search ended, LinkedIn was answered and no dialog is open', async () => {
  const seen = [];
  let end, answer, dialogs = 2;
  const done = openAfterSearch(new Promise(resolve => { end = resolve; }), {answered: () => { seen.push('linkedin'); return new Promise(resolve => { answer = resolve; }); },
    busy: () => dialogs > 0, wait: async () => { seen.push('waits'); dialogs -= 1; }, open: async () => { seen.push('details'); return true; }});
  const turn = () => new Promise(resolve => setImmediate(resolve));
  await turn();
  assert.deepEqual(seen, [], 'the search still runs');
  end(); await turn();
  assert.deepEqual(seen, ['linkedin']);
  answer();
  assert.equal(await done, true);
  assert.deepEqual(seen, ['linkedin', 'waits', 'waits', 'details']);
});

test('LinkedIn is asked after the search, never beside it', async () => {
  const jobs = (await import('node:fs')).readFileSync(new URL('../../../renderer/pages/jobs.js', import.meta.url), 'utf8');
  assert.ok(jobs.indexOf('askLinkedinOnPress(why)') > jobs.indexOf('await window.pilot.refresh(why)'));
});
