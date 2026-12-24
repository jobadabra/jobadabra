// The Jobs page's form read over IPC (lib/apply-handlers.js triageReadOrWhy): a failed read says that it failed and logs its cause with the job in app.log (#2650).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {triageReadOrWhy} from '../../../lib/apply-handlers.js';
import {logTo} from '../../../lib/log.js';
import {logText} from '../../log-text.mjs';

// Gitar on #2867: the first version was handed the window log, which keeps a line only while a pipeline task runs; the default must be app.log itself.
test('a read that fails says so and writes why, with the job, to app.log (#2650)', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'triage-log-'));
  logTo(folder);
  const answer = await triageReadOrWhy(async () => { throw new Error('the hidden browser did not start'); }, 'https://jobs.example/1', undefined, async () => true);
  assert.deepEqual(answer, {unreadable: true, why: 'notStarted'});
  const written = logText(path.join(folder, 'app.log'));
  assert.match(written, /triage: the form read failed/);
  assert.match(written, /jobs\.example\/1/);
  assert.match(written, /the hidden browser did not start/);
});

test('a read that throws before its promise is still caught; a read that answers is passed through unlogged', async () => {
  const lines = [];
  const log = (...args) => lines.push(args);
  assert.deepEqual(await triageReadOrWhy(() => { throw new Error('bad url'); }, 'x', log, async () => true), {unreadable: true, why: 'notStarted'});
  assert.deepEqual(await triageReadOrWhy(async ({url}) => ({url, auto: true}), 'https://jobs.example/2', log), {url: 'https://jobs.example/2', auto: true});
  assert.deepEqual(lines, [['apply', 'triage: the form read failed', {url: 'x', error: 'bad url'}]]);
});

test('the Apply readiness IPC hands the read no logger of its own, so the read logs to app.log', () => {
  const source = fs.readFileSync(new URL('../../../lib/apply-handlers.js', import.meta.url), 'utf8');
  assert.match(source, /readForm: \(job, \{look = false\} = \{\}\) => cloudReadOf\(storage\)\?\.readForm\(job\) \?\? triageReadOrWhy\(given => background\.triageRead\(\{\.\.\.given, look\}\), job\.url\)/);
});

// The owner's app.log, 19 Dec 2026 09:08 UTC: 15 forms "could not be read" in two minutes with no network.
test('a form that failed while the network is down says offline, never that the form could not be read; a page the site itself answered keeps its reason', async () => {
  const url = 'https://jobs.example/3', down = async () => false, log = () => {}, failed = {unreadable: true, why: 'unreadable'};
  assert.deepEqual(await triageReadOrWhy(async () => failed, url, log, down), {unreadable: true, why: 'offline'});
  assert.deepEqual(await triageReadOrWhy(async () => { throw new Error('no browser'); }, url, log, down), {unreadable: true, why: 'offline'});
  assert.deepEqual(await triageReadOrWhy(async () => failed, url, log, async () => true), failed);
  // As the reader sends it (lib/triage-reader.js report): the site's own 404 or 410 as a number, or none when the AI read the page as closed (Codex on #4976).
  for (const gone of [{unreadable: true, why: 'posting_gone', answered: 404}, {unreadable: true, why: 'posting_gone', answered: 410}, {unreadable: true, why: 'posting_gone'}]) assert.deepEqual(await triageReadOrWhy(async () => gone, url, log, down), gone);
  assert.deepEqual(await triageReadOrWhy(async () => ({simple: true}), url, log, async () => assert.fail('a form that was read asks nothing')), {simple: true});
  assert.equal(await triageReadOrWhy(async () => null, url, log, down), null, 'a Cancel stays a Cancel');
});
