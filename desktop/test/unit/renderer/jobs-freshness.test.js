// A342 (seen live by the owner in 0.9.112, via coordinator 27): after a restart Notion did not answer for 152 s, the engine's fallback list (rows with no sent date) replaced the good saved copy on screen,
// the Sent tab said "Nothing sent this week" although 13 applications were sent since 17 Dec, and nothing read the list again once the internet was back.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RETRY_MS, keepShown, retryAfter, sentEmpty} from '../../../renderer/jobs-freshness.js';

test('A342: a stale answer never replaces a list already on screen; with nothing on screen it is shown, and a fresh answer always is', () => {
  const shown = [{url: 'a', applied_on: '2026-12-20'}];
  assert.equal(keepShown(shown, {stale: true, jobs: [{url: 'a'}]}), true, 'the saved copy with its sent dates stays');
  assert.equal(keepShown([], {stale: true, jobs: [{url: 'a'}]}), false, 'nothing better on screen: the fallback list is still worth showing');
  assert.equal(keepShown(shown, {stale: false, jobs: []}), false);
});

test('A342: after a stale or failed read the list is read again with growing pauses, at most every 5 minutes', () => {
  assert.deepEqual([0, 1, 2, 3, 9].map(retryAfter), [30000, 60000, 120000, 300000, 300000]);
  assert.equal(RETRY_MS.at(-1), 5 * 60000);
});

test('A342: Sent says it is empty only after a fresh read; before, it says the list is loading', () => {
  assert.equal(sentEmpty({fresh: false}), 'loading');
  assert.equal(sentEmpty({fresh: true}), 'empty');
});

// 27's condition: when the saved copy on screen has sent rows, Sent lists THOSE, never "Loading…" (the loading words are only for an empty list read before a fresh one).
test('A342: a stale answer keeps the saved copy, so Sent still lists its sent rows; "Loading…" is only for a list with none', async () => {
  const {install} = await import('../../tiny-dom.js');
  install();
  globalThis.window.pilot = new Proxy({}, {get: () => async () => null});   // the page's imports ask the app for nothing here
  const {justSent} = await import('../../../renderer/pages/applying-page.js');
  const now = Date.parse('2026-12-24T12:00:00Z'), saved = [{url: 'https://jobs.example.test/a', title: 'SRE', company: 'Acme', status: 'applied', stage: 'Applied', applied_on: '2026-12-20'}];
  const fallback = {stale: true, jobs: [{url: 'https://jobs.example.test/a', title: 'SRE', company: 'Acme', status: 'applied', stage: null, applied_on: ''}]};
  const shown = keepShown(saved, fallback) ? saved : fallback.jobs;
  assert.equal(justSent(shown, now).length, 1, 'Sent lists the saved sent row');
  assert.equal(justSent(fallback.jobs, now).length, 0, 'the fallback alone would have shown none: this was the bug');
});

// Claude review on #5421: only the start was guarded, while a write's re-read, the live reload and the re-read loop still painted any answer. Every read now lands through one function.
test('A342: in pages/jobs.js every list read reaches the screen through landList; only the saved copy at the start paints directly', async () => {
  const {readFileSync} = await import('node:fs');
  const source = readFileSync(new URL('../../../renderer/pages/jobs.js', import.meta.url), 'utf8');
  const paints = source.split('\n').filter(line => /showJobsData\(/.test(line) && !/^\s*(\/\/|\*)/.test(line) && !/export function showJobsData/.test(line));
  assert.equal(paints.length, 2, paints.join('\n'));
  assert.ok(paints.some(line => /withoutProfileVerdict\(saved\.result\)/.test(line)), 'the saved copy at the start');
  assert.ok(paints.some(line => /^\s*showJobsData\(fresh\);$/.test(line)), 'inside landList');
  for (const path of ['paint: fresh => { landList(fresh)', 'land: fresh => { landList(fresh)', 'if (landList(fresh)) renderJobs()', 'if (fresh) landedAs = landList(fresh)', 'landList(await writes.read({limit: jobsLimit}))']) assert.ok(source.includes(path), path);
});

// Claude review on #5421: reload.fresh() from every landing dropped a change the live reload owed during its own read; it belongs to the start and the re-read only.
test('A342: reload.fresh() runs only in afterFresh (the start and the re-read), never inside landList', async () => {
  const {readFileSync} = await import('node:fs');
  const source = readFileSync(new URL('../../../renderer/pages/jobs.js', import.meta.url), 'utf8');
  const code = source.replace(/\/\/.*$/gm, '');   // comments name it too
  const body = name => code.slice(code.indexOf(`function ${name}(`), code.indexOf('\n}\n', code.indexOf(`function ${name}(`)));
  assert.ok(!/reload\.fresh\(\)/.test(body('landList')), 'not in landList');
  assert.ok(/reload\.fresh\(\)/.test(body('afterFresh')), 'in afterFresh');
  assert.equal(code.match(/reload\.fresh\(\)/g).length, 1);
});
