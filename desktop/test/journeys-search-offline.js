// A Mac with no internet on a scheduled search: it waits instead of ending "done, 0 jobs", and searches when the connection is back; registered by journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {due, startSchedule} from '../lib/schedule.js';
import {finishSearch} from '../lib/search-retry.js';

const hoursAgo = h => new Date(Date.now() - h * 3600 * 1000).toISOString();   // clock: relative to now, whenever this runs
const until = async done => { for (const end = Date.now() + 5000; !done() && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 5)); };

// Why (1 Jan 2027, telemetry): one install's scheduled searches ended "done" with 0 jobs for four days while nothing could be reached.
test('scenario: a lookup answers with no internet, then the connection drops mid-search: neither uses up the slot, and the search runs once it is back', async () => {
  const saved = {setupDone: true, lastSearchAt: hoursAgo(5), schedule: {mail: 0, insights: 'off'}}, before = saved.lastSearchAt, ran = [], seen = [];
  const storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch)};
  const net = [false, false, true, true, false];   // what each ask for a site gets: the start waits for two answers in a row, then the search finds none
  const answers = async () => net.shift() ?? true;
  const schedule = startSchedule(storage, {search: async () => {
    ran.push('search');
    await finishSearch(storage, {trigger: 'schedule', code: 0, result: {new: 0}, startedAt: hoursAgo(0)}, {answers});
    seen.push([saved.lastSearchAt === before, due(saved)]);
  }}, null, {firstCheck: 0, retryMs: 5, settleEvery: 1, online: async () => true, answers});
  try {
    await until(() => seen.length === 1);   // nothing starts until a site answers
    assert.deepEqual(seen[0], [true, true], 'the search that lost the connection kept its slot and is still due');
    assert.deepEqual([ran.length, net.length], [1, 0], 'asked until a site answered, then one search');
  } finally { schedule.stop(); }
});
