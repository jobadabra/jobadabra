// The employer index is downloaded in the background at every app start, never in the demo, one check at a time, and a failed one is one log line.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {START_MS, checkIndex, startIndexChecks} from '../../../lib/index-early.js';

test('app start schedules one check of the employer index, never in the demo', async () => {
  const runs = [], timers = [];
  const run = (_, args) => { runs.push(args); return Promise.resolve({code: 0}); };
  startIndexChecks({storage: {}, run, DEMO: false, later: (fn, ms) => timers.push([fn, ms])});
  assert.deepEqual(timers.map(([, ms]) => ms), [START_MS]);
  timers[0][0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(runs, [['src.employer_index']]);
  startIndexChecks({storage: {}, run, DEMO: true, later: (fn, ms) => timers.push([fn, ms])});
  assert.equal(timers.length, 1, 'the demo downloads nothing');
});

test('a check already running is shared, and a failed one never throws', async () => {
  let calls = 0, finish;
  const run = () => { calls += 1; return new Promise(resolve => { finish = resolve; }); };
  const first = checkIndex({}, run), second = checkIndex({}, run);
  assert.equal(first, second);
  await new Promise(resolve => setImmediate(resolve));
  finish({code: 1});
  await first;
  assert.equal(calls, 1);
  await checkIndex({}, () => Promise.reject(new Error('no python')));
});
