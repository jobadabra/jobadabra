// A journey scenario of Find jobs, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): a search ends, and its report leaves the computer whole.
import assert from 'node:assert/strict';
import {test} from 'node:test';

// #4618 (12 Dec 2026): the sender kept the first 20 fields of any event; a finished search has up to 35 and its own facts come last, so every report that read its sources lost them.
test('scenario: a search that read its sources every way ends: the request sent holds every field, its engine, trigger and result too', async () => {
  const {FIELDS, READ_METHODS, READ_MEASURES, reportSearch} = await import('../lib/search-report.js');
  const {create} = await import('../lib/telemetry.js');
  const files = {}, settings = {}, posted = [];
  const storage = {settings: () => settings, saveSettings: next => Object.assign(settings, next), secret: () => '', readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  const telemetry = create(storage, {version: '1', fetcher: async (_url, options) => { posted.push(JSON.parse(options.body)); return {ok: true}; }});
  const measured = {family: 'hospitality', country: 'CH', city: 'zurich', in_places: 40, scored: 12, fit70: 3, first_s: 9, tenth_s: 41, first_fit70_s: 77,
    ...Object.fromEntries(READ_METHODS.flatMap(method => READ_MEASURES.map(measure => [`read_${method}_${measure}`, 1])))};
  await reportSearch(storage, telemetry, {startedAt: 't', ok: true, trigger: 'schedule'}, async () => ({code: 0, stdout: JSON.stringify(measured)}));
  await telemetry.flush();
  const sent = posted.flatMap(body => body.events || body).find(item => item.kind === 'search');
  assert.deepEqual(Object.keys(FIELDS).filter(field => !(field in sent)), []);
  assert.deepEqual([sent.engine, sent.trigger, sent.result], ['api', 'schedule', 'done']);
});
