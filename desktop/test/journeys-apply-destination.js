// A start links to its own application in Applying.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {applyDialogOutcome} from '../renderer/apply-dialog-model.js';
import {resultView} from '../renderer/apply-result-model.js';

test('scenario: one hidden application starts beside an older session and keeps its own Applying destination', async () => {
  const existing = {id: 'older', url: 'https://jobs.example.test/earlier', background: {state: 'filling'}};
  const started = {url: 'https://jobs.example.test/new', title: 'Fictional Engineer', company: 'Glacier Labs'};
  const controller = createBackgroundApplyController({}, {
    config: () => ({mode: 'fill', chosenAt: 'c1'}), token: () => 'fictional', log() {},
    store: {queue: async (url, session, mode) => ({ok: true, url, session, mode, state: 'queued'})},
    browser: {ready: () => true, start: async () => ({owner: 'fixture'})},
    terminals: {list: () => [existing], byUrl: () => null, record: () => null, startForm: item => item},
  });
  const result = await controller.enqueue([started], 'fill');
  assert.equal(result.ok, true, result.error);
  const [session] = result.sessions;
  assert.ok(session && session !== existing.id);
  assert.deepEqual(applyDialogOutcome(result).toast.target, {view: 'sessions', session});
  assert.equal(resultView(result).rows[0].session, session);
  assert.match(result.message, /in Applying/);
});
