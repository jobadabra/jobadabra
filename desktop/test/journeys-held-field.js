// A held form's desktop field shortcut follows its session's browser and never reopens a posting.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {registerApplyHandlers} from '../lib/apply-handlers.js';

test('scenario: Open in form passes the exact checklist label to the held session, even with another job tab at the same URL', async t => {
  terminals._reset();
  t.after(() => terminals._reset());
  const handlers = new Map(), opened = [], url = 'https://jobs.example.test/northwind';
  registerApplyHandlers({DEMO: false, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, storage: {settings: () => ({})}, background: {
    reveal: async (session, label) => { opened.push([session, label]); return {ok: true, found: !!label}; },
  }});
  terminals.startForm({id: 'held', url, company: 'Northwind'});
  terminals.record('held').background = {mode: 'fill', state: 'needs_user_handoff'};

  const review = await handlers.get('reviewFocus')({}, 'held', 'Work location', url);
  assert.deepEqual(opened, [['held', 'Work location']]);
  assert.deepEqual([review.taken, review.went, review.found], [true, 'live', true]);

  terminals.setStage('held', 'window');
  const moved = await handlers.get('reviewFocus')({}, 'held', 'Work location', url);
  assert.equal(moved.went, 'window');
  assert.equal(opened.length, 1, 'the old hidden tab is not used after a move to its own window');
});
