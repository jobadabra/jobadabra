// Guard: safety — a batch chosen from the list on screen (A57) never starts a job this app has dismissed, applied to, deleted, is applying to, or drafted again since that list was read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {beforeEach, test} from 'node:test';
import {start} from '../../../lib/apply.js';
import * as pipeline from '../../../lib/pipeline-commands.js';
import {SHOWN_MAX_MS, kitChanged, shownJobs} from '../../../lib/shown-list.js';
import {createStorage} from '../../../lib/storage.js';
import * as terminals from '../../../lib/terminals.js';
import * as viewCache from '../../../lib/view-cache.js';

const row = (i, more = {}) => ({code: `n${i}`, url: `https://jobs.example.test/shown-${i}`, title: `Role ${i}`, company: 'Example Co', status: 'saved', stage: 'Kit ready', kit: true, fit: 90 - i, ...more});
let made = 0;
/** The list as a read that began `age` ms ago left it on screen. */
function screen({age = 60_000, rows = [0, 1, 2, 3].map(i => row(i))} = {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-shown-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({notionIds: {NOTION_APPLICATIONS_DB: `ws-${++made}`}, apply: {mode: 'fill', chosenAt: '2026-12-21T00:00:00Z'}});
  viewCache.remember(storage, 'jobs', {jobs: rows, total: rows.length, readAt: new Date(Date.now() - age).toISOString()});
  return storage;
}
/** One Background batch -> the codes it queued and how often it read the whole list. `store`: what that read answers. */
async function press(storage, n, {jobCodes, store = [row(0), row(1), row(2), row(3)]} = {}) {
  let reads = 0, queued = [];
  await start(storage, {n, mode: 'background', applyMode: 'fill', jobCodes}, () => assert.fail('no browser opens'), async () => { reads++; return {jobs: store}; }, undefined, undefined, null, () => {},
    {release: async () => false, shown: asked => shownJobs(storage, asked), enqueue: async chosen => { queued = chosen.map(job => job.code); return {ok: true, outcomes: chosen.map(job => ({url: job.url, status: 'started'}))}; }});
  return {queued, reads};
}
beforeEach(t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-12-21T10:00:00Z')});
  viewCache.releaseHeldWrites();
});

test('a list read minutes ago chooses at once, the best jobs first; ticked jobs too', async () => {
  assert.deepEqual(await press(screen(), 2), {queued: ['n0', 'n1'], reads: 0});
  assert.deepEqual(await press(screen(), 2, {jobCodes: ['n3', 'n2']}), {queued: ['n2', 'n3'], reads: 0});
});

test('dismissed, applied or deleted here since: not chosen, even though the store would still list it', async () => {
  const storage = screen();
  viewCache.statusChanged(storage, row(0).url, 'dismissed', 'Closed');
  viewCache.statusChanged(storage, row(1).url, 'applied', 'Applied');
  viewCache.jobDeleted(storage, row(2).url);
  assert.deepEqual(await press(storage, 1), {queued: ['n3'], reads: 0});
});

test('a job this app is applying to now is not chosen again', async () => {
  const storage = screen(), running = terminals.startForm({id: 'running', url: row(0).url, title: '', company: ''});
  terminals.record(running.id).background = {mode: 'fill', state: 'filling'};
  try { assert.deepEqual(await press(storage, 1), {queued: ['n1'], reads: 0}); } finally { terminals.remove(running.id); }
});

test('the whole list is read when the one on screen is too old, of unknown age, short of a job asked for, or from before a kit was drafted here', async () => {
  assert.equal((await press(screen({age: SHOWN_MAX_MS + 1000}), 2)).reads, 1);
  assert.equal((await press(screen({rows: [row(0), row(1, {kit: false})]}), 2)).reads, 1);
  assert.equal((await press(screen(), 2, {jobCodes: ['n0', 'elsewhere'], store: [row(0), row(9, {code: 'elsewhere'})]})).reads, 1);
  const unknown = screen(); viewCache.remember(unknown, 'jobs', {jobs: [row(0), row(1)]});
  assert.equal((await press(unknown, 2)).reads, 1);
  const local = screen(); local.saveSettings({store: 'sqlite'});
  assert.equal((await press(local, 2)).reads, 1, 'this computer\'s own store is always read');
  const drafted = screen(); kitChanged(drafted);
  assert.equal((await press(drafted, 2)).reads, 1);
});

test('the age counts from the moment the store was asked, not from its answer', async t => {
  const storage = screen(), before = Date.now();
  const read = await pipeline.jobs(storage, 200, async () => { t.mock.timers.tick(60_000); return {code: 0, stdout: '{"jobs":[],"total":0}'}; });
  assert.equal(Date.parse(read.readAt), before, 'stamped before the slow read');
});
