// A scheduled search with no network waits for it (lib/schedule.js, lib/network-up.js; owner, 14 Dec 2026: "Yes, same PR"). Scenario: the owner's Mac woke, the search
// started before any name resolved, ended after 2 s as failed, and counted as the search of those 4 hours.
import test from 'node:test';
import assert from 'node:assert/strict';
import {networkUp} from '../../../lib/network-up.js';
import {cleanTop} from '../../../renderer/run-result-card.js';
import {failureHead, runPill} from '../../../renderer/run-status.js';
import {due, startSchedule} from '../../../lib/schedule.js';
import {finishSearch} from '../../../lib/search-retry.js';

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

// Why (1 Jan 2027, telemetry): 21 of 22 scheduled searches of one real install ended "done, 0 jobs" with nothing reachable; a lookup answering from the cache is enough to start one.
test('every scheduled search asks for an answer, not only the start\'s: none, and it waits', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const settings = {setupDone: true, lastSearchAt: hoursAgo(1), schedule: {mail: 0, insights: 'off'}}, ran = [], answers = [false, true];
  const schedule = startSchedule({settings: () => settings}, {search: async () => { ran.push('search'); settings.lastSearchAt = hoursAgo(0); }}, null,
    {firstCheck: 0, retryMs: 5, online: async () => true, answers: async () => answers.shift()});
  t.mock.timers.tick(0); await settle();   // the start's check: nothing due
  settings.lastSearchAt = hoursAgo(5);
  t.mock.timers.tick(10 * 60 * 1000); await settle();   // a later check: due, and no site answers
  assert.deepEqual([ran, settings.lastSearchAt < hoursAgo(4)], [[], true]);
  t.mock.timers.tick(5); await settle();   // asked again soon, and one answers
  schedule.stop();
  assert.deepEqual([ran, answers], [['search'], []]);
});

test('a scheduled search that reached nothing is not the slot\'s search, and it runs again once the connection is back', async () => {
  const saved = {setupDone: true, lastSearchAt: hoursAgo(5)}, before = saved.lastSearchAt;
  const storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch)};
  const run = {trigger: 'schedule', code: 0, result: {new: 0}, startedAt: hoursAgo(0)};
  assert.equal(await finishSearch(storage, run, {answers: async () => false}), true);
  assert.deepEqual([saved.lastSearchAt === before, saved.lastSearchOk, due(saved)], [true, false, true]);
  assert.equal(await finishSearch(storage, run, {answers: async () => true}), false);   // it reached the sites and they had nothing new: a search
  assert.equal(due(saved), false);
});

// The real shapes: the result file has no counts (src/run_result.py publish); they are in the run's report (src/daily_helpers.py).
test('a search that read something, or a person\'s own press, counts as before without asking', async () => {
  const report = extra => JSON.stringify({started_at: new Date().toISOString(), new: 0, changed: 0, funnel: {fetched: 0, employers: {read: 0, unchanged: 0}}, ...extra});
  for (const [trigger, extra] of [['schedule', {new: 2}], ['schedule', {funnel: {fetched: 40}}], ['schedule', {funnel: {fetched: 0, employers: {unchanged: 3}}}], ['you', {}]]) {
    const saved = {lastSearchAt: hoursAgo(5)}, storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch), readText: () => report(extra)};
    assert.equal(await finishSearch(storage, {trigger, code: 0, result: {v: 1, ok: true, added: []}, startedAt: hoursAgo(0)}, {answers: async () => { throw new Error('asked'); }}), false);
  }
});

test('an earlier run\'s report, or one that read nothing, does not pass for this search', async () => {
  for (const report of [{started_at: hoursAgo(5), new: 3}, {started_at: new Date().toISOString(), new: 0, feeds: 10, funnel: {fetched: 0, employers: {read: 0}}}]) {
    const saved = {lastSearchAt: hoursAgo(5)}, storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch), readText: () => JSON.stringify(report)};
    assert.equal(await finishSearch(storage, {trigger: 'schedule', code: 0, result: null, startedAt: hoursAgo(0)}, {answers: async () => false}), true);
  }
});

test('its row says "Not run" and the sentence, not "Failed" and not "done"', () => {
  const words = "Couldn't reach the internet. Jobadabra searches again when the connection is back.";
  const row = {kind: 'search', ok: false, offline: true, result: words, summary: words, log: []};
  assert.equal(runPill(row, {long: true})[1], 'warn');
  assert.equal(failureHead(row, 'Find jobs'), null, 'the result box must not call it a crash (seen in the first screenshot)');
  assert.equal(cleanTop(row, {kind: 'search'}).title, words);
});

test('a network that never answers the check after it is not searched for ever: the third such search counts', async () => {
  const saved = {lastSearchAt: hoursAgo(5)}, storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch)};
  const run = {trigger: 'schedule', code: 0, result: {new: 0}, startedAt: hoursAgo(0)}, said = [];
  for (let i = 0; i < 3; i++) said.push(await finishSearch(storage, run, {answers: async () => false}));
  assert.deepEqual([said, due(saved), saved.searchRetries], [[true, true, false], false, 0]);
});
