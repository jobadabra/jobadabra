// Live batch regressions from the ten-job run, using only fictional jobs and folders.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as dialog from '../../../renderer/apply-dialog-model.js';
import * as session from '../../../renderer/session-time.js';
import * as jobs from '../../../renderer/jobs-view.js';
import * as identity from '../../../lib/app-identity.js';
import {createBatchState, batchHooks} from '../../../lib/apply-batch-state.js';
import {batchView, begunToast, batchControls} from '../../../renderer/batch-card.js';
const read = file => fs.readFileSync(new URL('../../../renderer/' + file, import.meta.url), 'utf8');

test('only an AI stop with a subsequent answer offers restart', () => {
  const batch = {state: 'stopped', aiStop: true, recovered: true};
  assert.equal(batchControls(batch).action, 'restart');
  assert.equal(batchControls({...batch, recovered: false}).action, 'ai');
  assert.equal(batchControls({...batch, byYou: true}).action, null);
  assert.match(begunToast({asked: 10, mode: 'auto'}).title, /Full automation/);
});
test('the stop retains job names and distinguishes earlier failures from credit stops', async () => {
  const store = createBatchState(), ctx = store.begin(3, 'fill', {jobCodes: ['a','b','c'], tailorFirst: true});
  ctx.limited('AiLimit: Gemini: no credit');
  await batchHooks(ctx, {}).run(async () => ({stopped: true, outcomes: ['Unreadable', 'AiLimit: no credit', 'Stopped'].map((reason, i) => ({title: String(i), reason, status: 'failed'}))}));
  const batch = store.current();
  assert.deepEqual(batch.leftJobs.map(item => item.why), ['failed','credits','credits']);
  assert.deepEqual(batch.jobCodes, ['a','b','c']);
  assert.match(batchView(batch).more, /2 not prepared/);
});
test('dialog remembers valid preferences without confirmation or picked jobs', () => {
  const map = new Map(), storage = {getItem: k => map.get(k), setItem: (k,v) => map.set(k,v)};
  dialog.rememberBatch({count: 8, mode: 'fill', tailor: false, autoConfirmedAt: 'old'}, storage);
  dialog.rememberBatch({count: 11}, storage);
  assert.deepEqual(dialog.batchDefaults(true, storage), {count: 8, mode: 'fill', tailor: false});
});
test('Jobs and the batch card use one local 24-hour clock, including midnight', () => {
  assert.match(session.sessionTime(new Date(2026,11,17,0,48)), /00:48$/);
  assert.equal(session.sessionTime('invalid'), '');
});
test('Jobs palette includes visible toolbar commands and skips unavailable ones', () => {
  const nodes = new Map(['filter-text','sort-by','jobs-select','jobs-more'].map(id => [id,{id, hidden: id === 'jobs-more'}]));
  assert.deepEqual(jobs.jobsCommands(id => nodes.get(id)).map(node => node.id), ['filter-text','sort-by','jobs-select']);
  assert.match(read('pages/nav.js'), /jobsCommands\(/);
});
test('wheel over a non-scrolling region moves Jobs without stealing nested scrolling', () => {
  const main = {scrollTop: 20, clientHeight: 300, scrollHeight: 900};
  assert.equal(jobs.wheelDistance({deltaY: 2, deltaMode: 1}, main), 32);
  assert.equal(jobs.wheelDistance({deltaY: 2, ctrlKey: true}, main), 0);
});
test('a closed posting has a secondary Dismiss before either Apply branch', () => {
  const source = read('pages/jobs-render.js');
  assert.match(source, /postingGone\(readOf\(job.url\)\)[\s\S]*?row-main secondary[\s\S]*?setStatus\('dismissed'\)[\s\S]*?job.kit \|\| job.ready/);
});
test('footer and header select the newest completed search and keep its own step', () => {
  const runs = [{kind:'search', endedAt:'2026-12-15', ok:false}, {kind:'search', endedAt:'2026-12-16', step:'Scoring jobs', ok:false}];
  assert.equal(jobs.latestRefresh({runs}).step, 'Scoring jobs');
  assert.equal(jobs.latestRefresh({runs,lastSearchAt:'2026-12-17',lastSearchOk:true}).ok,true);
});
test('only the inactive sibling is offered and a replaced folder cannot be trashed', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'old-ui-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const active = path.join(root,identity.DATA_NAME), old = path.join(root,identity.LEGACY_NAME);
  fs.mkdirSync(active); fs.mkdirSync(old);
  fs.writeFileSync(path.join(old,'demo'), Buffer.alloc(1048576));
  assert.equal(await identity.olderFolder(root,old),null);
  const info = await identity.olderFolder(root,active);
  assert.equal(info.mb,1);
  fs.renameSync(old,old+'-saved'); fs.symlinkSync(active,old,'junction');
  assert.equal(await identity.olderFolder(root,active),null);
});

test('a Gemini daily quota sets a credit verdict until an answer succeeds', async () => {
  const {onKeyVerdict, keyHeard, keyWorked} = await import('../../../lib/ai/refusals.js');
  const heard = [], stop = onKeyVerdict(({ok, why}) => heard.push(ok || why));
  try {
    keyHeard('gemini','fixture',{status:429,daily:true});
    keyWorked('gemini','fixture');
    assert.deepEqual(heard,['credits',true]);
  } finally { stop(); }
});

test('a real draft loop breaks at the first limit and leaves the rest unattempted', async () => {
  const store = createBatchState(), ctx = store.begin(10);
  ctx.step('kit', 4, 10, 'Engineer');
  ctx.limited('AiLimit: no credit');
  await batchHooks(ctx, {}).run(async () => ({stopped: true, outcomes: [{status: 'failed', title: 'Engineer', reason: 'AiLimit: no credit'}]}));
  assert.equal(batchView(store.current()).more, '7 not prepared: the AI had no credit');
});

test('the old folder row belongs to Data beside the local files path', () => {
  const data = read('index.html').split('data-settings-page="data"')[1].split('data-settings-page=')[0];
  assert.match(data, /id="data-folder"[\s\S]+id="older-folder" hidden/);
});

test('a finished refresh with no live step uses the last known search progress', () => {
  const run = {kind: 'search', ok: false, log: ['Searching job boards…', 'Scored 3 of 7 jobs', 'Unexpected error']};
  assert.equal(jobs.refreshStep(run), 'Scored 3 of 7 jobs');
  assert.equal(jobs.refreshStep({...run, log: []}), '');
});
