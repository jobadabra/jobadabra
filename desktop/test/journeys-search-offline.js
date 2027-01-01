// A Mac with no internet on a scheduled search: it waits instead of ending "done, 0 jobs", and searches when the connection is back; registered by journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {due, startSchedule} from '../lib/schedule.js';
import {finishSearch} from '../lib/search-retry.js';

const hoursAgo = h => new Date(Date.now() - h * 3600 * 1000).toISOString();   // clock: relative to now, whenever this runs

// Why (1 Jan 2027, telemetry): one install's scheduled searches ended "done" with 0 jobs for four days while nothing could be reached.
test('scenario: a lookup answers with no internet, then the connection drops mid-search: neither uses up the slot, and the search runs once it is back', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const turns = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const saved = {setupDone: true, lastSearchAt: hoursAgo(1), schedule: {mail: 0, insights: 'off'}}, ran = [];
  const storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch)};
  const net = [false, true, false, true, true];   // each ask for a site: no answer; yes, but gone by the search's end; back for the next search
  const answers = async () => net.shift() ?? true;
  const schedule = startSchedule(storage, {search: async () => {
    ran.push(await finishSearch(storage, {trigger: 'schedule', code: 0, result: {new: 0}, startedAt: hoursAgo(0)}, {answers}));
  }}, null, {firstCheck: 0, retryMs: 5, online: async () => true, answers});
  const pass = async ms => { t.mock.timers.tick(ms); await turns(); };
  await pass(0);   // the start's check: nothing due
  saved.lastSearchAt = hoursAgo(5);
  await pass(10 * 60 * 1000);
  assert.deepEqual(ran, [], 'a lookup answers but no site does: nothing starts');
  await pass(5);
  assert.deepEqual([ran, due(saved), saved.searchRetries], [[true], true, 1], 'it lost the connection: still due');
  await pass(10 * 60 * 1000);
  schedule.stop();
  assert.deepEqual([ran, due(saved), saved.searchRetries], [[true, false], false, 0], 'back: it searched, and that search counts');
});
