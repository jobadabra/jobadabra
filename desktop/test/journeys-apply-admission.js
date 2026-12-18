// Batch admission is checked before preparing fictional applications.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {start} from '../lib/apply.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {MAX_BACKGROUND_SESSIONS} from '../lib/background-slots.js';

test('scenario: a full owned browser rejects a batch before any of its kits or CVs are prepared', async () => {
  const held = Array.from({length: MAX_BACKGROUND_SESSIONS}, (_, i) => ({id: 'held-' + i, url: 'https://jobs.example.test/held-' + i, background: {state: 'filling'}}));
  const jobs = [{url: 'https://jobs.example.test/new', title: 'Fictional engineer', company: 'Glacier Labs', code: 'new', status: 'saved', stage: 'Saved', kit: false}];
  const storage = {settings: () => ({apply: {mode: 'fill', chosenAt: 'c1'}})};
  const controller = createBackgroundApplyController(storage, {
    config: () => storage.settings().apply, token: () => 'fictional', log() {},
    browser: {ready: () => true, start: () => assert.fail('no browser start')},
    terminals: {list: () => held, byUrl: () => null},
  });
  const work = [];
  const result = await start(storage, {n: 3, mode: 'background', applyMode: 'fill'},
    () => assert.fail('no Chrome launch'), async () => ({jobs}), undefined, undefined, async () => { work.push('kit'); return {ok: true}; }, undefined, {
      admit: candidates => controller.canQueue('fill', null, candidates), enqueue: () => assert.fail('no background dispatch'),
      tailor: async () => { work.push('CV'); return {ok: true}; },
    });
  assert.equal(result.ok, false);
  assert.deepEqual(work, []);
  assert.deepEqual(result.outcomes.map(row => row.status), ['not-started']);
  assert.equal(held.length, MAX_BACKGROUND_SESSIONS);
});
