// A Send the site confirmed is recorded on the job of the session that sent it, kept until the store takes it, and counts as sent everywhere meanwhile.
// Replays the owner's case (23 Dec 2026, 0.9.106): cancelled, filled on our server, handed back, sent here, confirmed, and "This job isn't in your list": the page's address was another spelling of the job's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {jobs as readList} from '../../../lib/pipeline-commands.js';
import {localEnv} from '../../../lib/server-env.js';
import {judgeConfirmation} from '../../../lib/server-pages.js';
import {asSent, OWED_KEPT_MS, owedSends, settleOwed} from '../../../lib/owed-sends.js';
import {strictSetSecret} from '../../strict-set-secret.js';

const OWN = 'https://www.example.test/careers/job/?gh_jid=8366599', PAGE = 'https://www.example.test/careers/jobs/8366599', AT = Date.parse('2026-12-23T14:19:01Z');
const SESSION = {id: 's1', kind: 'form', url: OWN, title: 'SRE', company: 'Example', outcome: '', background: {state: 'submitting', mode: 'fill'}};

/** One computer: its settings outlive `app()`, as a restart does. `store`: what the stage write answers. */
function computer({store = async () => ({ok: true}), listed = []} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-owed-')), writes = [];
  let settings = {};
  const storage = {settings: () => settings, saveSettings: patch => { settings = JSON.parse(JSON.stringify({...settings, ...patch})); }, secret: () => 't', setSecret: strictSetSecret(), path: (...parts) => path.join(dir, ...parts),
    readText: () => { throw new Error('no file'); }, writeText: () => {}};
  const env = () => localEnv(storage, () => {}, {readJobs: async () => ({jobs: listed}), matchOf: async () => null, stageOf: async () => { throw new Error('the stage cannot be read'); }, wait: async () => {}, runs: {receiptRun: async () => ({ok: true})},
    setStatus: async (_storage, url, status, extra) => { writes.push([url, status, ...(extra?.on ? [extra.on] : [])]); return store(url); }});
  const mark = (url, why, more) => env().markApplied(url, why, more);
  const sessions = {get: id => (id === 's1' ? SESSION : null), record: () => null};
  const confirmed = (body, more = {}) => judgeConfirmation(storage, {page: `${PAGE}/confirmation`, ...body}, {client: null, judge: async () => ({confirmation: true, host: 'www.example.test', path: '/confirmation'}),
    background: {outcome: async () => ({ok: true})}, sessions, mark, ...more});
  return {storage, writes, mark, confirmed, answer: next => { store = next; }};
}
const SENT = {job: PAGE, session: 's1', background: {session: 's1', owner: 'o1', humanAt: 1}};

test('a confirmed Send is recorded on the session\'s own job, whatever the page\'s address says and although the list does not hold it', async () => {
  const mac = computer();
  const answer = await mac.confirmed(SENT);
  assert.deepEqual([answer.ok, answer.error, mac.writes], [true, '', [[OWN, 'applied']]]);
  assert.deepEqual(owedSends(mac.storage), []);
});

test('a write the store does not take is kept, asked again after a restart until it is saved, with the day it was sent', async t => {
  t.mock.timers.enable({apis: ['Date'], now: AT});
  const mac = computer({store: async () => ({ok: false, error: 'busy'})});
  assert.equal((await mac.confirmed(SENT)).ok, false);
  assert.deepEqual(owedSends(mac.storage).map(each => [each.url, each.company]), [[OWN, 'Example']]);
  mac.writes.length = 0;
  t.mock.timers.setTime(AT + 26 * 3600000);   // the app was closed; it starts the next day
  await settleOwed(mac.storage, mac.mark);
  assert.equal(owedSends(mac.storage).length, 1, 'still refused: still owed');
  await settleOwed(mac.storage, mac.mark);
  assert.equal(mac.writes.length, 3, 'not again at once: it waits longer after each refusal');
  mac.answer(async () => ({ok: true}));
  t.mock.timers.setTime(AT + 30 * 3600000);
  await settleOwed(mac.storage, mac.mark);
  const sent = new Date(AT), day = [sent.getFullYear(), sent.getMonth() + 1, sent.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  assert.deepEqual([mac.writes.at(-1), owedSends(mac.storage)], [[OWN, 'applied', day], []]);
});

test('until it is saved the job reads as Applied in the job list and nothing may start it again', async () => {
  const mac = computer({store: async () => { throw new Error('locked'); }});
  await mac.confirmed(SENT);
  const rows = [{url: OWN, status: 'kit_ready', stage: 'Kit ready'}, {url: 'https://www.example.test/other', status: 'kit_ready', stage: 'Kit ready'}, {url: 'x', status: 'applied', stage: 'Interviewing'}];
  const {jobs} = await readList(mac.storage, 200, async () => ({code: 0, stdout: JSON.stringify({jobs: rows})}));
  assert.deepEqual(jobs.map(job => [job.status, job.stage]), [['applied', 'Applied'], ['kit_ready', 'Kit ready'], ['applied', 'Interviewing']]);
  const store = createBackgroundApplyStore(mac.storage, {log: () => {}, call: async (_storage, entity, method, args) => (method === 'get' ? {id: 'a1', url: args.url, stage: 'Kit ready'} : method === 'list' ? [] : '')});
  for (const mode of ['fill', 'auto']) await assert.rejects(store.queue(OWN, 's2', mode, {mode, chosenAt: 'now', autoConfirmedAt: 'now'}), /not eligible/);
  assert.equal(asSent(mac.storage, {url: OWN, stage: 'Interviewing'}).stage, 'Interviewing', 'a later stage stays');
});

test('a tab in Chrome: its own job when the list holds it, the session\'s when the page only spells that one differently, else no guess', async () => {
  const chrome = {job: PAGE, session: 's1'}, other = 'https://www.example.test/careers/jobs/7777777';
  const mac = computer();
  assert.equal((await mac.confirmed(chrome)).ok, true);
  assert.deepEqual(mac.writes, [[OWN, 'applied']]);
  const listed = computer({listed: [{url: other, title: 'Other', company: 'Example', status: 'kit_ready'}]});
  await listed.confirmed({...chrome, job: other});
  assert.deepEqual(listed.writes, [[other, 'applied']]);
  const unknown = computer(), answer = await unknown.confirmed({...chrome, job: other});
  assert.deepEqual([answer.error, unknown.writes, owedSends(unknown.storage)], ['This job isn\'t in your list', [], []]);
});

test('an owed Send is let go after a month, and a settings file that cannot be written never stops the mark', async t => {
  t.mock.timers.enable({apis: ['Date'], now: AT});
  const mac = computer({store: async () => ({ok: false, error: 'job not found'})});
  await mac.confirmed(SENT);
  t.mock.timers.setTime(AT + OWED_KEPT_MS + 1);
  assert.deepEqual(owedSends(mac.storage), []);
  const full = computer();
  full.storage.saveSettings = () => { throw new Error('disk full'); };
  assert.equal((await full.confirmed(SENT)).ok, true);
});

test('the timer never writes a Send whose first write is still under way', async () => {
  let release;
  const mac = computer({store: () => new Promise(resolve => { release = () => resolve({ok: true}); })}), first = mac.confirmed(SENT);
  while (!release) await new Promise(resolve => setImmediate(resolve));
  await settleOwed(mac.storage, mac.mark);
  release();
  assert.equal((await first).ok, true);
  assert.deepEqual([mac.writes.length, owedSends(mac.storage)], [1, []]);
});
