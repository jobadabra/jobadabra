// A342: after a stale or failed read the job list is read again by itself until a fresh one lands, with growing pauses and at once when the computer is online again (renderer/pages/jobs-reread.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReread} from '../../../renderer/pages/jobs-reread.js';

function rig(answers) {
  const timers = [], landed = [], lines = [];
  let goOnline = () => {};
  const reread = createReread({read: async () => answers.shift() ?? null, land: list => landed.push(list), log: (what, facts) => lines.push([what, facts.tries]),
    later: (fn, ms) => { timers.push({fn, ms}); return timers.length; }, stop: () => {}, online: fn => { goOnline = fn; }, now: () => 0});
  return {reread, timers, landed, lines, online: () => goOnline()};
}

test('A342: stale, stale, then fresh: two tries at growing pauses, then the fresh list lands and the reads stop', async () => {
  const r = rig([{stale: true, jobs: []}, {stale: false, jobs: [{url: 'a', applied_on: '2026-12-20'}]}]);
  r.reread.stale();
  r.reread.stale();   // a second stale read while one waits plans nothing more
  assert.deepEqual(r.timers.map(each => each.ms), [30000]);
  await r.timers[0].fn();
  assert.deepEqual(r.timers.map(each => each.ms), [30000, 60000], 'still stale: the next pause is longer');
  await r.timers[1].fn();
  assert.deepEqual([r.landed.length, r.timers.length], [1, 2], 'fresh: painted, nothing more planned');
  assert.deepEqual(r.lines.map(([what]) => what.split(':')[1].trim().split(' ')[0]), ['still', 'a']);
});

test('A342: the computer online again reads at once, without waiting for the pause', async () => {
  const r = rig([{stale: false, jobs: []}]);
  r.reread.stale();
  r.online();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(r.landed.length, 1);
});

test('A342: once a fresh list landed elsewhere, going online reads nothing', async () => {
  const r = rig([{stale: false, jobs: []}]);
  r.reread.stale();
  r.reread.done();
  r.online();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(r.landed.length, 0);
});
