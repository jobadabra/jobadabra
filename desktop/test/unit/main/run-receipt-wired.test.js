// markApplied, the one step every confirmed submit passes (the person's press and the hidden browser's alike), stamps the fill's run row after the job is Applied; a failed stamp never undoes Applied.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as server from '../../../lib/server.js';
import {setWindowSignal} from '../../../lib/server-hooks.js';
import * as viewCache from '../../../lib/view-cache.js';
import {strictSetSecret} from '../../strict-set-secret.js';

const URL_ = 'https://jobs.example.test/acme/1';
const storage = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-receipt-'));
  return {settings: () => ({}), secret: () => 't', setSecret: strictSetSecret(), path: (...p) => path.join(dir, ...p)};
};
const envOf = ({stamps, statusOk = true, stamp = async () => ({ok: true})}) => server.localEnv(storage(), () => {}, {
  find: async () => ({url: URL_, title: 'SRE', company: 'Acme', status: 'kit_ready'}),
  setStatus: async () => ({ok: statusOk, error: 'no'}), stageOf: async () => 'Kit ready', wait: async () => {},
  runs: {receiptRun: async (url, at) => { stamps.push([url, at]); return stamp(url, at); }},
});

test('a confirmed submit stamps that job\'s fill row once, after Applied is saved', async () => {
  const stamps = [];
  const result = await envOf({stamps}).markApplied(URL_, 'a confirmation page');
  assert.equal(result.ok, true);
  assert.equal(stamps.length, 1);
  assert.equal(stamps[0][0], URL_);
  assert.match(stamps[0][1], /^\d{4}-\d\d-\d\dT/, 'the time of the receipt');
});

test('a job that could not be marked Applied is not stamped as submitted', async () => {
  const stamps = [];
  const result = await envOf({stamps, statusOk: false}).markApplied(URL_, 'a confirmation page');
  assert.equal(result.ok, false);
  assert.deepEqual(stamps, []);
});

test('a stamp that fails or finds no row never undoes Applied', async () => {
  for (const stamp of [async () => { throw new Error('store busy'); }, async () => ({ok: false, skipped: true})]) {
    const stamps = [];
    const result = await envOf({stamps, stamp}).markApplied(URL_, 'a confirmation page');
    assert.equal(result.ok, true, 'Applied stands');
    assert.equal(stamps.length, 1);
  }
});

// Why (14 Dec 2026, live test of a run on our servers): the jobs were Applied in the store, but the window kept its old list and offered them with an Apply button.
test('the window hears that a job became Applied, and hears nothing when it did not', async t => {
  const told = [];
  setWindowSignal((channel, payload) => told.push([channel, payload]));
  t.after(() => setWindowSignal(() => {}));
  await envOf({stamps: [], statusOk: false}).markApplied(URL_, 'a confirmation page');
  assert.deepEqual(told.filter(([channel]) => channel === 'moved'), []);
  await envOf({stamps: []}).markApplied(URL_, 'a confirmation page');
  assert.deepEqual(told.filter(([channel]) => channel === 'moved'), [['moved', ['applied']]]);
});

// Codex review of A102 (21 Dec 2026): the look-up of a confirmed Send now starts at the list the window has, and a failed save is asked again.
test('a look-alike from the old list never becomes Applied: only the very address is taken from it, the rest is looked up fresh', async () => {
  const at = `${'https://jobs.example.test/acme/jobs/'}123456`, files = new Map(), marked = [];
  const kept = {...storage(), readText: name => { if (!files.has(name)) throw new Error('none'); return files.get(name); }, writeText: (name, text) => files.set(name, text)};
  viewCache.remember(kept, 'jobs', {jobs: [{url: `${at}7`, title: 'Another job', company: 'Acme'}]});
  assert.equal(viewCache.recall(kept, 'jobs').result.jobs.length, 1, 'the window has its list');
  let reads = 0;
  const env = server.localEnv(kept, () => {}, {readJobs: async () => { reads++; return {jobs: [{url: at, title: 'SRE', company: 'Acme'}]}; }, setStatus: async (_storage, url) => { marked.push(url); return {ok: true}; }, runs: {receiptRun: async () => ({ok: true})}});
  assert.equal((await env.markApplied(at, 'a confirmation page')).ok, true);
  assert.deepEqual([marked, reads], [[at], 1]);
  assert.equal((await env.markApplied(`${at}7`, 'a confirmation page')).ok, true);
  assert.deepEqual([marked[1], reads], [`${at}7`, 1], 'one the window lists needs no read of the whole list');
});

test('a save whose answer was lost is not repeated over a newer stage; one that never arrived is', async () => {
  for (const [stage, saves] of [['Confirmation received', 1], ['Kit ready', 2]]) {
    let calls = 0;
    const env = server.localEnv(storage(), () => {}, {find: async () => ({url: URL_, title: 'SRE', company: 'Acme'}), stageOf: async () => stage, wait: async () => {},
      setStatus: async () => { calls++; if (calls === 1) throw new Error('the answer was lost'); return {ok: true}; }, runs: {receiptRun: async () => ({ok: true})}});
    assert.equal((await env.markApplied(URL_, 'a confirmation page')).ok, true);
    assert.equal(calls, saves, stage);
  }
});
