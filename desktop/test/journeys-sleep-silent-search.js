// A journey scenario, loaded by unit/main/journeys.test.js: a scheduled search on a computer that sleeps for hours without telling the app.
// 31 Dec 2026 (telemetry, Windows): awake under 2 minutes of 344, the search was stopped for "no output for 125 min" and counted as abandoned.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {awakeNow, noteTick, resetSleepForTests} from '../lib/awake.js';
import {startAttempt, startFlowHealth} from '../lib/flow-health.js';
import {LIMITS} from '../lib/pipeline-run.js';

test('scenario: a scheduled search sleeps for hours with no suspend event: it is neither silent nor abandoned on waking', t => {
  resetSleepForTests();
  t.after(() => { startFlowHealth(null); resetSleepForTests(); });
  t.mock.timers.enable({apis: ['Date'], now: 1e12});
  const told = [], timers = [];
  startFlowHealth({storage: {writeText() {}, readText: () => ''}, version: '1.0.0', track() {}, setTimer: fire => timers.push(fire), clearTimer() {}, record: (_, item) => { if (item.act === 'end') told.push([item.outcome, item.reason || '']); }});
  noteTick();   // the app's heartbeat
  const search = startAttempt('search', 'schedule'), lastOutput = awakeNow();
  t.mock.timers.tick(342 * 60_000);
  // Every overdue timer fires on waking, and these two come before the heartbeat's next tick.
  timers.shift()();   // Flow health's "no answer" deadline
  assert.ok(awakeNow() - lastOutput < LIMITS.idleMs, 'the run watchdog does not call it silent');
  assert.deepEqual(told, [], 'and nothing says the search was abandoned');
  search.end('ok');
  assert.deepEqual(told, [['ok', '']]);
});
