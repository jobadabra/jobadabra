// The search the app catches up at its start waits for the start-up work, at most 5 minutes; later checks never wait (A306, 24 Dec 2026, coordinator 27).
// Scenario: after a restart the caught-up search started beside the start-up reads (load 708), spent 97 s of its 3 minutes before reading, and scored 0 of 769.
import test from 'node:test';
import assert from 'node:assert/strict';
import {startSchedule} from '../../../lib/schedule.js';

const hoursAgo = h => new Date(Date.now() - h * 3600 * 1000).toISOString();   // clock: relative to now, whenever this runs
const until = async done => { for (const end = Date.now() + 5000; !done() && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 5)); };
const due = () => ({setupDone: true, lastSearchAt: hoursAgo(5), schedule: {mail: 0, insights: 'off'}});

test('the caught-up search starts after two quiet looks, not while the start-up work runs', async () => {
  const settings = due(), seen = [];
  let busy = 3, searched = false;
  const schedule = startSchedule({settings: () => settings}, {search: async () => { searched = true; seen.push(`search after ${busy}`); settings.lastSearchAt = hoursAgo(0); }}, null,
    {firstCheck: 0, settled: () => { seen.push(busy); busy = Math.max(0, busy - 1); return busy === 0 && seen.length > 3; }, pause: async () => {}});
  await until(() => searched);
  schedule.stop();
  assert.ok(seen.length >= 5, `looked until quiet twice: ${seen}`);
  assert.equal(seen.at(-1), 'search after 0');
});

test('at most 5 minutes: still busy, the search starts anyway (its own 3 minutes start then)', async () => {
  const settings = due();
  let now = 0, searched = 0;
  const schedule = startSchedule({settings: () => settings}, {search: async () => { searched = now; settings.lastSearchAt = hoursAgo(0); }}, null,
    {firstCheck: 0, clock: () => now, settled: () => false, pause: async ms => { now += ms; }});
  await until(() => searched);
  schedule.stop();
  assert.equal(searched, 5 * 60 * 1000);
});

test('a later check and a busy app: no wait (only the start waits)', async () => {
  const settings = {setupDone: true, lastSearchAt: hoursAgo(1), schedule: {mail: 0, insights: 'off'}};
  let looked = 0, searched = false, read = 0;
  const schedule = startSchedule({settings: () => { read += 1; return settings; }}, {search: async () => { searched = true; }}, null,
    {firstCheck: 0, settled: () => { looked += 1; return false; }, pause: async () => {}});
  await until(() => read > 0);
  await new Promise(resolve => setImmediate(resolve));
  settings.lastSearchAt = hoursAgo(5);   // due later, at a 10-minute check: not the start
  schedule.stop();
  assert.equal(looked, 0, 'nothing due at the start: no wait');
  assert.equal(searched, false);
});

test('names resolve but our site does not answer (24 Dec 2026: every read said "fetch failed"): the caught-up search waits, never starts, and goes once the site answers', async () => {
  const settings = due(), before = settings.lastSearchAt;
  let now = 0, asked = 0, searched = false;
  const schedule = startSchedule({settings: () => settings}, {search: async () => { searched = true; settings.lastSearchAt = hoursAgo(0); }}, null,
    {firstCheck: 0, retryMs: 5, clock: () => now, online: async () => true, settled: () => true, answers: async () => { asked += 1; return asked > 400; }, pause: async ms => { now += ms; }});
  await until(() => asked >= 300);
  assert.equal(searched, false, 'not started while our site says nothing, past the 5 minutes too');
  assert.equal(settings.lastSearchAt, before, 'not counted as a search');
  await until(() => searched);
  schedule.stop();
  assert.equal(searched, true, 'started once it answered');
});
