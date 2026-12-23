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

// A281 (23 Dec 2026, 0.9.107): a scheduled search ended at its 3 minutes just after a wake, with no network to save its end. The bell said "time limit", the bar "nothing was heard from it".
test('scenario: a search ends at its 3 minutes with no network, the app starts again: the store and the list both say it ended by time', async () => {
  const history = await import('../lib/run-history.js'), {closeOrRetry} = await import('../lib/run-ending.js');
  const id = 'a1b2c3d4e5f60718293a4b5c6d7e8f90', url = `https://app.notion.com/p/${id}`, ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();   // clock: relative the reader asks the real clock
  const saved = {Status: 'Running', Summary: ''}, storage = {secret: () => 'token', settings: () => ({notionIds: {NOTION_CRON_RUNS_DB: 'db'}})};
  const page = () => ({id, url, created_time: ago(120), last_edited_time: ago(120), properties: {Started: {date: {start: ago(120)}}, Mode: {select: {name: 'scheduled'}}, Status: {select: {name: saved.Status}},
    Trigger: {select: {name: 'Mac schedule'}}, Summary: {rich_text: [{plain_text: saved.Summary}]}}});
  let online = false;
  const fetcher = async (_url, init) => {
    if (!online) throw new TypeError('fetch failed');
    if (init.method === 'PATCH') { const {Status, Summary} = JSON.parse(init.body).properties; Object.assign(saved, {Status: Status.select.name, Summary: Summary.rich_text[0].text.content}); }
    const body = init.method === 'POST' ? {results: [page()]} : page();
    return {ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: new Map()};
  };
  await closeOrRetry(() => history.closeStopped(storage, url, 'Ended', {fetcher}), 'run', []);   // no network, and the app is closed before it tries again
  assert.equal(saved.Status, 'Running');
  const locals = [{id: 1, kind: 'search', notionUrl: url, startedAt: ago(120), endedAt: ago(117), ok: true, endedByTime: true, new: 0, log: []}];
  online = true;
  await history.closeQuiet(storage, {fetcher, locals});
  assert.equal(saved.Status, 'Warnings');
  assert.match(saved.Summary, /^Ended at the search's 3 minutes/);
  const [run] = history.merge(await history.list(storage, {fetcher}), locals).runs;
  assert.deepEqual([run.ok, run.endedByTime], [true, true]);
  assert.doesNotMatch(String(run.result), /nothing was heard/);
});
