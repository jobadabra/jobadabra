// A run another Mac made on the same store raises no red notice here (lib/app-notify.js announceRuns): this computer's own, and our servers' runs, still do.
// Why (1 Jan 2027, seen in real use): the owner's other Mac failed an insight while it slept, and this Mac said "Insight had problems" while its own insight was running fine.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAppNotify} from '../../../lib/app-notify.js';
import {noteOpened, OPENED_FILE} from '../../../lib/opened-rows.js';
import {runState} from '../../../lib/run-state.js';

test('a failed run of another Mac says nothing here; this Mac\'s, and a server\'s, are still told', t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2027-01-01T04:06:00Z')});
  t.after(() => { runState.notionRuns = null; });
  const files = {}, output = [];
  const storage = {settings: () => ({}), readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
  const app = createAppNotify({DEMO: false, Notification: {isSupported: () => false}, app: {}, getStorage: () => storage,
    targets: {clean: x => x}, toWindow: (channel, value) => { if (channel === 'toast') output.push(value.target.run); }, getWindow: () => null, getRunning: () => null});
  const row = (id, extra) => ({id, pageId: `p${id}`, notionUrl: `store:cron_runs/${id}`, kind: 'insight', ok: false, where: 'mac', startedAt: '2027-01-01T04:02:00Z', endedAt: '2027-01-01T04:05:30Z', ...extra});
  runState.notionRuns = [];
  app.announceRuns();
  noteOpened(storage, 'store:cron_runs/2');
  assert.ok(files[OPENED_FILE]);
  runState.notionRuns = [row(1), row(2), row(3, {where: 'github'}), row(4, {kind: 'mail', ok: true, off: true})];
  app.announceRuns();
  assert.deepEqual(output.sort(), [2, 3]);
});
