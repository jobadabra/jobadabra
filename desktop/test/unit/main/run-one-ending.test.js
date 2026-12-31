// One run, one ending (A281, 23 Dec 2026, seen live on 0.9.107): a scheduled search ended at its 3 minutes, the engine left without saving its end, and the bar said "Stopped without
// finishing: nothing was heard from it" over "Find jobs finished at 22:40" while the bell said "ended at the time limit". The scenario, from the engine's exit to the next start to the screen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {CLOSE} from '../../../lib/run-ending.js';
import * as pipeline from '../../../lib/pipeline.js';
import * as history from '../../../lib/run-history.js';

const PAGE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90', URL = `https://app.notion.com/p/${PAGE}`;
const json = body => ({ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: new Map()});
const now = Date.now(), at = minutesAgo => new Date(now - minutesAgo * 60000).toISOString();   // clock: relative the reader asks the real clock
const row = (status = 'Running', summary = '') => ({id: PAGE, url: URL, created_time: at(120), last_edited_time: at(120), properties: {Started: {date: {start: at(120)}}, Mode: {select: {name: 'scheduled'}},
  Status: {select: {name: status}}, Trigger: {select: {name: 'Mac schedule'}}, Summary: {rich_text: [{plain_text: summary}]}}});
const local = more => ({id: now - 120 * 60000, kind: 'search', trigger: 'schedule', notionUrl: URL, startedAt: at(120), endedAt: at(117), ok: true, endedByTime: true, new: 0, log: [], ...more});
const saved = calls => calls.filter(call => call[0] === 'PATCH').map(call => JSON.parse(call[2]).properties).map(p => [p.Status.select.name, p.Summary.rich_text[0].text.content]);

// The engine as a small program that opens its row and is killed before it can save its end; the store refuses the first `failures` calls (no network just after a wake).
async function killed({failures}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ending-')), calls = [], realFetch = globalThis.fetch;
  fs.writeFileSync(path.join(dir, 'killed.py'), `import os, signal, time\nsignal.signal(signal.SIGTERM, lambda *_: os.kill(os.getpid(), 9))\nprint('Cronjob run logged: ${URL}', flush=True)\ntime.sleep(60)\n`);
  let closed = () => {}, left = failures;
  const written = new Promise(resolve => { closed = resolve; });
  globalThis.fetch = async (url, init) => {
    if (left-- > 0) throw new TypeError('fetch failed');
    calls.push([init?.method, String(url), init?.body]);
    if (init?.method === 'PATCH') closed();
    return json(row());
  };
  const storage = {settings: () => ({}), secret: name => (name === 'NOTION_TOKEN' ? 'token' : ''), saveSettings: () => {}, path: (...parts) => path.join(dir, ...parts)};
  let timer;
  try {
    const {endedByTime} = await pipeline.run(storage, ['killed'], () => {}, {PYTHONPATH: dir}, {stopAfterMs: process.platform === 'win32' ? 5000 : 1500});
    assert.equal(endedByTime, true);
    await Promise.race([written, new Promise(resolve => { timer = setTimeout(resolve, 5000); })]);
  } finally { clearTimeout(timer); globalThis.fetch = realFetch; }
  return saved(calls);
}

test('a search killed at its 3 minutes is saved as ended by time, and a close that fails is tried again', async () => {
  const again = CLOSE.againMs;
  CLOSE.againMs = [20, 20];
  try {
    const ended = await killed({failures: 2});
    assert.equal(ended.length, 1, 'closed once, on the third try');
    assert.equal(ended[0][0], 'Warnings', 'ended by time: never Failed');
    assert.match(ended[0][1], /^Ended at the search's 3 minutes/);
  } finally { CLOSE.againMs = again; }
});

test('the next start closes a quiet row with the end this Mac saw, and says "nothing was heard" only when it saw none', async () => {
  const play = async locals => {
    const calls = [];
    const fetcher = async (url, init) => { calls.push([init.method, String(url), init.body]); return json(init.method === 'POST' ? {results: [row()]} : row()); };
    await history.closeQuiet({secret: () => 'token', settings: () => ({notionIds: {NOTION_CRON_RUNS_DB: 'db'}}), readText: () => JSON.stringify([row().url.replace(/-/g, '').toLowerCase()])}, {fetcher, locals});   // this computer opened the row (lib/opened-rows.js)
    return saved(calls)[0];
  };
  const [status, words] = await play([local()]);
  assert.equal(status, 'Warnings');
  assert.match(words, /^Ended at the search's 3 minutes/);
  assert.deepEqual(await play([local({ok: false, endedByTime: false, summary: 'Stopped by you.'})]), ['Failed', 'Stopped by you.']);
  assert.match((await play([]))[1], /nothing was heard from it after/);
  assert.match((await play([local({endedAt: undefined})]))[1], /nothing was heard from it after/, 'a record with no end knows no more than the row');
});

test('the list tells one ending: this Mac\'s, over a row that never got its own', () => {
  const lost = 'Stopped without finishing: nothing was heard from it after 12/23/2026, 10:37:00 PM.';
  for (const [name, page] of [['closed by an earlier version', row('Failed', lost)], ['still Running', row()]]) {
    const {runs, live} = history.merge([history.fromRow(page)], [local()]);
    assert.equal(live, null, name);
    assert.equal(runs.length, 1, name);
    assert.deepEqual([runs[0].ok, runs[0].endedByTime, runs[0].result], [true, true, undefined], `${name}: no sentence of the row's`);
  }
  const alone = history.merge([history.fromRow(row('Failed', lost))], []).runs[0];
  assert.equal(alone.result, lost, 'with no record of this Mac the row is all that is known');
  const failed = history.merge([history.fromRow(row('Failed', 'Notion refused the key'))], [local({ok: false})]).runs[0];
  assert.equal(failed.result, 'Notion refused the key', 'a real failure keeps its reason');
  const fine = history.merge([history.fromRow(row('OK', '3 new jobs from 40 sites'))], [local({endedByTime: false})]).runs[0];
  assert.equal(fine.result, '3 new jobs from 40 sites', 'a row that has its end keeps its words');
});
