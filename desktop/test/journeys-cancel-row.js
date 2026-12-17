// Coordinator 27's run of 17 Dec 2026 (07:04-07:07Z), registered by journeys.test.js: Applying → drawer ⋯ → Cancel application → yes. The row says "Cancelling…" while the store is
// written (1.2-6.6 s in the log), then leaves; Jobs, opened afterwards, is drawn again without the session (no "View session").
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {registerSessionHandlers} from '../lib/session-handlers.js';
import {createStaleRows} from '../renderer/jobs-stale.js';

test('scenario: one Cancel from the Applying drawer says Cancelling…, leaves, and Jobs opens on fresh rows', async () => {
  terminals._reset();
  const handles = new Map();
  let release;
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, appLog: () => {}, storage: {settings: () => ({}), saveSettings: () => {}}, getWindow: () => null,
    here: path.resolve(import.meta.dirname, '..'), DEMO: false, nativeImage: {createFromPath: () => ({})}, dialog: {showMessageBox: async () => ({response: 0})},
    background: () => ({cancel: async () => ({closed: true})}), closeTab: async () => true,
    review: {queueClose: () => {}, tabOpen: () => undefined, delivered: async () => false, tabOf: () => '', forget: () => {}, allStates: () => []},
    pipeline: {unapply: () => new Promise(resolve => { release = () => resolve({ok: true}); })}, server: {}, claudeConsent: async () => true});
  terminals.startForm({id: 'grafana', url: 'https://jobs.example.test/grafana', company: 'Example Labs'});
  let jobsShown = false, jobsDrawn = 0;
  const rows = createStaleRows({shown: () => jobsShown, render: () => { jobsDrawn++; }});
  const cancel = handles.get('sessionCancel')({}, 'grafana');
  for (let turn = 0; !release && turn < 50; turn++) await new Promise(setImmediate);
  assert.equal(terminals.get('grafana')?.cancelling, true, 'the row says Cancelling… at once');
  release();
  assert.equal((await cancel).ok, true);
  assert.equal(terminals.get('grafana'), null, 'then it leaves');
  rows.sessionsChanged();   // the window hears the removal while it shows Applying
  jobsShown = true;
  rows.pageOpened('jobs');
  assert.equal(jobsDrawn, 1, 'Jobs opens on fresh rows: no "View session" for the cancelled job');
});
