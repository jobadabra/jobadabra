// A342 (seen live by the owner in 0.9.112, via coordinator 27): after a restart Notion did not answer for 152 s, the engine's fallback list (rows with no sent date) replaced the good saved copy on screen,
// the Sent tab said "Nothing sent this week" although 13 applications were sent since 17 Dec, and nothing read the list again once the internet was back.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RETRY_MS, keepShown, retryAfter, sentEmpty} from '../../../renderer/jobs-freshness.js';

test('A342: a stale answer never replaces a list already on screen; with nothing on screen it is shown, and a fresh answer always is', () => {
  const shown = [{url: 'a', applied_on: '2026-12-20'}];
  assert.equal(keepShown(shown, {stale: true, jobs: [{url: 'a'}]}), true, 'the saved copy with its sent dates stays');
  assert.equal(keepShown([], {stale: true, jobs: [{url: 'a'}]}), false, 'nothing better on screen: the fallback list is still worth showing');
  assert.equal(keepShown(shown, {stale: false, jobs: []}), false);
});

test('A342: after a stale or failed read the list is read again with growing pauses, at most every 5 minutes', () => {
  assert.deepEqual([0, 1, 2, 3, 9].map(retryAfter), [30000, 60000, 120000, 300000, 300000]);
  assert.equal(RETRY_MS.at(-1), 5 * 60000);
});

test('A342: Sent says it is empty only after a fresh read; before, it says the list is loading', () => {
  assert.equal(sentEmpty({fresh: false}), 'loading');
  assert.equal(sentEmpty({fresh: true}), 'empty');
});
