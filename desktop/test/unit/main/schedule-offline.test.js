// A scheduled search with no network waits for it (lib/schedule.js, lib/network-up.js; owner, 14 Dec 2026: "Yes, same PR"). Scenario: the owner's Mac woke, the search
// started before any name resolved, ended after 2 s as failed, and counted as the search of those 4 hours.
import test from 'node:test';
import assert from 'node:assert/strict';
import {networkUp} from '../../../lib/network-up.js';
import {startSchedule} from '../../../lib/schedule.js';

const hoursAgo = h => new Date(Date.now() - h * 3600 * 1000).toISOString();   // clock: relative to now, whenever this runs
const until = async done => { for (const end = Date.now() + 5000; !done() && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 5)); };

test('with no network nothing starts and nothing is counted; once it is back the search runs, once', async () => {
  const settings = {setupDone: true, lastSearchAt: hoursAgo(5), lastMailAt: hoursAgo(30)}, before = settings.lastSearchAt, ran = [], early = [];
  let asked = 0;
  const schedule = startSchedule({settings: () => settings}, {
    search: async () => { ran.push('search'); settings.lastSearchAt = hoursAgo(0); },
    mail: async () => { ran.push('mail'); settings.lastMailAt = hoursAgo(0); },
  }, null, {firstCheck: 0, retryMs: 5, online: async () => {
    asked += 1;
    if (asked <= 4) early.push(ran.length, settings.lastSearchAt === before);
    return asked >= 4;
  }});
  await until(() => ran.length === 2);
  schedule.stop();
  assert.deepEqual(early, [0, true, 0, true, 0, true, 0, true], 'while it waits: nothing ran, not counted as a search');
  assert.deepEqual(ran, ['search', 'mail']);
  assert.equal(asked, 4, 'asked again until it answered, not only at the next 10-minute check');
});

test('the network is not asked about when nothing is due', async () => {
  const settings = {setupDone: true, lastSearchAt: hoursAgo(1), schedule: {mail: 0, insights: 'off'}};
  let asked = 0, read = 0;
  const schedule = startSchedule({settings: () => { read += 1; return settings; }}, {search: async () => {}}, null, {firstCheck: 0, online: async () => { asked += 1; return true; }});
  await until(() => read > 0);
  await new Promise(resolve => setImmediate(resolve));
  schedule.stop();
  assert.equal(asked, 0);
});

test('networkUp: one host that resolves is enough; none, or no answer in time, is no network; a test run never asks', async () => {
  const notFound = async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND'), {code: 'ENOTFOUND'}); };
  assert.equal(await networkUp({env: {}, lookup: async host => (host !== 'boards-api.greenhouse.io' ? notFound() : {address: '192.0.2.1'})}), true);
  assert.equal(await networkUp({env: {}, lookup: notFound}), false);
  assert.equal(await networkUp({env: {}, lookup: () => new Promise(() => {}), ms: 10}), false);
  assert.equal(await networkUp({env: {JOBADABRA_E2E: '1'}, lookup: () => assert.fail('asked')}), true);
});
