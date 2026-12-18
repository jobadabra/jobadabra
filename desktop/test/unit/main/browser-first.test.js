// Jobadabra's browser comes before anything that costs time or AI credit (13 Dec 2026, the owner's app: 40 s of kit drafting a job, then no form was read): the job check and an Apply batch.
// Every runner is a fake: nothing here opens a browser or drafts a kit.
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {start} from '../../../lib/apply.js';
import {registerApplyHandlers} from '../../../lib/apply-handlers.js';

const MISSING = {ok: false, code: 'BACKGROUND_BROWSER_MISSING', error: "Download Jobadabra's browser first: about 200 MB, only once.", outcomes: []};

function handlers({browser, select = null, check = null}) {
  const handles = new Map(), calls = [];
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: () => null, needsNotion: () => null, claudeConsent: async () => true, staleNote: () => '',
    background: {cannotRead: () => (browser ? '' : 'noBrowser'), canQueue: check || (() => (browser ? {ok: true} : MISSING)), triageRead: async () => { calls.push('read'); return {unreadable: true, why: 'timeout'}; }, handle: () => ({}), cancelTriage: async () => {}},
    applyRunner: {start: async (...args) => {
      calls.push('start');
      if (!select) return {ok: true, message: 'started'};
      args[2] = () => assert.fail('no real browser');
      args[3] = async () => ({jobs: select});
      args[6] = async () => assert.fail('no draft when slots are full');
      args[8].tailor = async () => assert.fail('no tailoring when slots are full');
      return start(...args);
    }},
    ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log: () => {}, here: path.resolve(import.meta.dirname, '../../..'), toWindow: () => {}, track: () => {}, prepareKitFor: async () => { calls.push('kit'); return {ok: false, stopped: true}; },
    startClaude: () => ({}), getRecipeReporter: () => null, cloud: {}, storage: {settings: () => ({apply: {mode: 'fill', chosenAt: 'c1'}})}});
  return {handles, calls};
}
const JOB = {url: '', code: 'ab12', title: 'Role', kit: false};   // no address: the store is never asked

test('the job check drafts no kit without the browser and answers why; with it the kit comes first', async () => {
  const without = handlers({browser: false});
  const done = await without.handles.get('applyReadiness')({}, JOB);
  assert.deepEqual([done.check, without.calls], [{unreadable: true, why: 'noBrowser'}, []]);
  const there = handlers({browser: true});
  await there.handles.get('applyReadiness')({}, JOB);
  assert.deepEqual(there.calls, ['kit', 'read']);
});

test('an Apply press on one job still gets its kit: the person may fill it in Chrome', async () => {
  const {handles, calls} = handlers({browser: false});
  await handles.get('applyReadiness')({}, JOB, {say: true});
  assert.equal(calls[0], 'kit');
});

test('an Apply batch for the hidden browser is refused before any kit is drafted, with the answer that offers the download', async () => {
  const {handles, calls} = handlers({browser: false});
  assert.equal((await handles.get('apply')({}, {n: 3, mode: 'settings'})).code, 'BACKGROUND_BROWSER_MISSING');
  assert.deepEqual(calls, []);
});

test('a hidden batch checks actual candidates for room before drafting or tailoring', async () => {
  const select = [
    {url: 'https://jobs.example.test/ready', code: 'ready', title: 'SRE', company: 'Glacier Labs', status: 'saved', stage: 'Kit ready', kit: true},
    {url: 'https://jobs.example.test/missing', code: 'missing', title: 'Cloud Engineer', company: 'Example Air', status: 'saved', stage: 'Saved', kit: false},
  ];
  const checks = [], refusal = {ok: false, error: 'Fictional browser full', outcomes: [{status: 'not-started'}]};
  const check = async (_mode, _batch, jobs) => {
    checks.push(jobs.map(job => job.code));
    return jobs.length ? refusal : {ok: true};
  };
  const {handles, calls} = handlers({browser: true, select, check});
  assert.deepEqual(await handles.get('apply')({}, {n: 3, mode: 'settings', tailorFirst: true}), refusal);
  assert.deepEqual(checks, [[], ['ready', 'missing']]);
  assert.deepEqual(calls, ['start']);
});
