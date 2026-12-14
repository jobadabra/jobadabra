// A journey scenario of Find jobs, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): a search ends, its report leaves the computer whole, and one that used its 3 minutes counts as finished.
import assert from 'node:assert/strict';
import {test} from 'node:test';

// #4618 (12 Dec 2026): the sender kept the first 20 fields of any event; a finished search has up to 35 and its own facts come last, so every report that read its sources lost them.
test('scenario: a search that read its sources every way ends: the request sent holds every field, its engine, trigger and result too', async () => {
  const {FIELDS, READ_METHODS, READ_MEASURES, reportSearch} = await import('../lib/search-report.js');
  const {create} = await import('../lib/telemetry.js');
  const files = {}, settings = {}, posted = [];
  const storage = {settings: () => settings, saveSettings: next => Object.assign(settings, next), secret: () => '', readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  const telemetry = create(storage, {version: '1', fetcher: async (_url, options) => { posted.push(JSON.parse(options.body)); return {ok: true}; }});
  const measured = {family: 'hospitality', country: 'CH', city: 'zurich', in_places: 40, scored: 12, run_scored: 14, fit70: 3, first_s: 9, tenth_s: 41, first_fit70_s: 77,
    ...Object.fromEntries(READ_METHODS.flatMap(method => READ_MEASURES.map(measure => [`read_${method}_${measure}`, 1])))};
  await reportSearch(storage, telemetry, {startedAt: 't', ok: true, trigger: 'schedule', endedByTime: true}, async () => ({code: 0, stdout: JSON.stringify(measured)}), undefined, async () => '1.2.1');
  await telemetry.flush();
  const sent = posted.flatMap(body => body.events || body).find(item => item.kind === 'search');
  assert.deepEqual(Object.keys(FIELDS).filter(field => !(field in sent)), []);
  assert.deepEqual([sent.engine, sent.trigger, sent.result], ['api', 'schedule', 'done']);
});

// 12 Dec 2026: most searches use their 3 minutes; the app stops the engine then, so its exit code is not 0, and PostHog got "ok: false" and no first search. The watchdog and a crash stay failures.
test('scenario: a search uses its 3 minutes and the app stops it: it counts as finished, whatever exit code the stop gave', async () => {
  const {searchDoneFacts} = await import('../lib/search-flow.js');
  const ok = facts => searchDoneFacts({seconds: 176, timedOut: '', endedByTime: false, ...facts}, 'run').ok;
  assert.deepEqual([ok({code: 0}), ok({code: 143, endedByTime: true}), ok({code: null, endedByTime: true})], [true, true, true]);
  assert.deepEqual([ok({code: 1}), ok({code: 124, timedOut: 'no output for 15 min'})], [false, false]);
  assert.deepEqual(searchDoneFacts({code: 143, seconds: 176, timedOut: '', endedByTime: true}, 'scheduled'), {ok: true, seconds: 180, mode: 'scheduled', timed_out: false});
});
