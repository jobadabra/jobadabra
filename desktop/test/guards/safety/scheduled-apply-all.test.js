// Guard: safety, money — Apply for me without a daily limit (lib/scheduled-apply.js; owner, 24 Dec 2026): without this it could go on for someone not on Pro or who never agreed, never end, send two groups at once, or skip a rule of a single run.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AUTO, CAPTCHA, MISSING, at, iso, job, setup} from '../../scheduled-apply-fixture.js';

const ALL = {applyAll: {at: iso(at(8)), answer: 'yes'}}, DAY = {schedule: {apply: 1}, apply: AUTO, scheduledApply: {apply: {since: iso(at(8))}}};
const many = n => Array.from({length: n}, (_, i) => job(i + 1));

test('on Pro, with their yes, every ready job goes: 3 at a time, one after the other, and the end is quiet', async () => {
  const sessions = [], {state, go} = setup({...DAY, ...ALL}, {jobs: many(8), pro: {is: true}, sessions});
  await go(at(9, 5));
  assert.equal(state.batches.length, 1);
  sessions.push({id: 's', background: {mode: 'auto', state: 'filling'}});
  await go(at(9, 15));
  assert.equal(state.batches.length, 1, 'the next ones wait until the last are through');
  sessions.length = 0;
  for (const minute of [25, 35, 45, 55]) await go(at(9, minute));
  assert.deepEqual(state.batches.map(batch => batch.n), [3, 3, 2]);
  assert.ok(state.batches.every(batch => batch.pick === 'auto'));
  assert.equal(new Set(state.settings.scheduledApply.taken).size, 8, 'each job once');
  assert.equal(state.settings.scheduledApply.more, null);
});

test('the limit stays: not on Pro, no yes, a no, Pro that ended, Ready to send, or yesterday\'s rest', async () => {
  const runs = async (settings, pro, hours = [at(9, 5), at(9, 15), at(9, 25)]) => { const w = setup({...DAY, ...settings}, {jobs: many(8), pro}); for (const hour of hours) await w.go(hour); return w.state.batches.length; };
  assert.equal(await runs(ALL, {is: false}), 1);
  assert.equal(await runs({}, {is: true}), 1);
  assert.equal(await runs({applyAll: {at: iso(at(8)), answer: 'no'}}, {is: true}), 1);
  assert.equal(await runs({...ALL, schedule: {ready: 1}, scheduledApply: {ready: {since: iso(at(8))}}}, {is: true}), 1);
  assert.equal(await runs(ALL, {is: true}, [at(23, 50), at(0, 10, 15)]), 1, 'a new day starts at its own time');
  const ended = {is: true}, w = setup({...DAY, ...ALL}, {jobs: many(8), pro: ended});
  await w.go(at(9, 5)); ended.is = false; await w.go(at(9, 15));
  assert.equal(w.state.batches.length, 1);
});

test('without a daily limit every other rule holds in each run, and one that starts nothing ends it', async () => {
  const jobs = [...many(3), job(4, {fit: 69}), {...job(5), url: 'https://www.linkedin.com/jobs/view/5'}, job(6), job(7)], reads = {[jobs[5].url]: CAPTCHA, [jobs[6].url]: MISSING};
  const w = setup({...DAY, ...ALL}, {jobs, reads, pro: {is: true}});
  for (const minute of [5, 15, 25, 35]) await w.go(at(9, minute));
  assert.deepEqual([w.state.batches.length, w.state.settings.scheduledApply.taken], [1, jobs.slice(0, 3).map(each => each.url)]);
  const off = setup({...DAY, ...ALL}, {jobs: many(8), pro: {is: true}});
  await off.go(at(9, 5)); off.state.settings = {...off.state.settings, apply: {...AUTO, autoConfirmedAt: ''}}; await off.go(at(9, 15)); await off.go(at(9, 25));
  assert.equal(off.state.batches.length, 1, 'Full automation switched off stops the next one');
  const stuck = setup({...DAY, ...ALL}, {jobs: many(8), unstarted: ['J1', 'J2', 'J3'], pro: {is: true}});
  for (const minute of [5, 15, 25]) await stuck.go(at(9, minute));
  assert.equal(stuck.state.batches.length, 1);
});
