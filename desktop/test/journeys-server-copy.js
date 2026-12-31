// A change on a screen reaches the account's copy on our servers: the saved read is rewritten, and one push follows after a quiet moment; registered by journeys.test.js.
// The real view cache and the real run (lib/store-run.js), with a stand-in for the send: nothing leaves this computer.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createStoreRun, SOON_MS} from '../lib/store-run.js';
import * as viewCache from '../lib/view-cache.js';

test('server copy: dismissing a job in the list sends the copy once, soon after, not at the next quarter-hour', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const files = {}, settings = {};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
  let pushes = 0;
  const parts = {agreed: () => true, readTables: async () => ({applications: [], matches: []}), readLinks: async () => ({}), pushStore: async () => { pushes++; return {ok: true, sent: 1}; }};
  const run = createStoreRun(storage, {env: {JOBADABRA_SERVER_STORE: '1'}, log: () => {}, parts, lists: async () => null});
  const stop = viewCache.onViewChange((name, result) => { if (name === 'jobs' || name === 'focus') run.changed(name, result); });   // as lib/cloud-handlers.js wires it
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  try {
    viewCache.remember(storage, 'jobs', {ok: true, jobs: [{url: 'https://jobs.example/1', status: 'saved'}]});
    t.mock.timers.tick(SOON_MS);
    await settle();
    assert.equal(pushes, 1);
    viewCache.statusChanged(storage, 'https://jobs.example/1', 'dismissed', 'Dismissed');
    t.mock.timers.tick(SOON_MS - 1);
    await settle();
    assert.equal(pushes, 1);
    t.mock.timers.tick(1);
    await settle();
    assert.equal(pushes, 2);
  } finally { stop(); }
});
