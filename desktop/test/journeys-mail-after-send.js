// Journey (A182), registered by journeys.test.js: a job the app marks Applied gets one Gmail check 3 minutes later, narrowed to mail since the last one; a job it could not save gets none.
// The app's own markApplied and scheduler; the check, the store's write and the clock are fakes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {mailAfterSendParts, startMailAfterSend} from '../lib/mail-after-send.js';
import {localEnv} from '../lib/server-env.js';

test('journey: Applied, then one check 3 minutes later', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-after-'));
  const NOON = new Date(2026, 11, 22, 12, 30).getTime();
  const kept = {setupDone: true, lastMailAt: new Date(NOON - 3600000).toISOString(), lastMailOkAt: new Date(NOON - 3600000).toISOString()};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: () => '', setSecret: () => {}, userData: dir, dataDir: dir, readText: () => '', writeText: () => {}};
  const asked = [], state = {now: NOON, due: null};
  const pipeline = {checkMail: async (...args) => { asked.push(args[3]); return {ok: true, run: {}}; }, running: () => null, queued: () => []};
  const running = startMailAfterSend(storage, {...mailAfterSendParts(storage, {pipeline, log: () => {}, notionGate: {tracking: () => true}}), connected: () => true, clock: () => state.now, log: () => {},
    timers: {set: (fn, ms) => { state.due = {fn, ms}; return state.due; }, clear: () => { state.due = null; }}});
  t.after(() => { running.stop(); fs.rmSync(dir, {recursive: true, force: true}); });
  const env = saved => localEnv(storage, () => {}, {find: async url => ({url, title: 'SRE', company: 'Acme', status: 'unreviewed'}), setStatus: async () => saved, runs: null, wait: async () => {}});
  await env({ok: false, error: 'no'}).markApplied('https://jobs.example.test/1');
  assert.equal(state.due, null, 'not saved: no check');
  await env({ok: true}).markApplied('https://jobs.example.test/1');
  assert.equal(state.due.ms, 3 * 60000);
  state.now += state.due.ms;
  await state.due.fn();
  assert.deepEqual(asked, [{sinceLast: true}]);
  assert.equal(kept.mailAfterSend, null);
});

test('journey: that check is quiet (no "started" notice); a scheduled check is not', async t => {
  const {checkMail} = await import('../lib/pipeline-tasks.js');
  const {running} = await import('../lib/pipeline-queue.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-quiet-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = {settings: () => ({}), saveSettings: () => {}, secret: () => '', setSecret: () => {}, userData: dir, dataDir: dir, readText: () => '', writeText: () => {}, readJson: (_, other) => other, writeJson: () => {}};
  for (const [sinceLast, quiet] of [[true, true], [false, undefined]]) {
    let seen;
    await checkMail(storage, () => {}, 'schedule', {sinceLast, execute: async () => { seen = running(); return {code: 0, stdout: '', result: null}; }});
    assert.equal(seen.quiet, quiet);
  }
  assert.match(fs.readFileSync(new URL('../renderer/pages/activity-panel.js', import.meta.url), 'utf8'), /trigger === 'schedule' && !running\.quiet\) toastMessage/);
});

test('journey: a job marked Applied goes to the next Gmail check as job and time, for the employer\'s receipt (A189)', async t => {
  const {checkMail} = await import('../lib/pipeline-tasks.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-sent-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const kept = {};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: () => '', setSecret: () => {}, userData: dir, dataDir: dir, readText: () => '', writeText: () => {}, readJson: (_, other) => other, writeJson: () => {}};
  const env = localEnv(storage, () => {}, {find: async url => ({url, title: 'SRE', company: 'Acme', status: 'unreviewed'}), setStatus: async () => ({ok: true}), runs: null, wait: async () => {}});
  const before = Date.now();   // clock: relative the send time is taken now, and only compared with now
  await env.markApplied('https://jobs.example.test/obs');
  let given;
  await checkMail(storage, () => {}, 'schedule', {execute: async (_, args, tee, extra) => { given = extra; return {code: 0, stdout: '', result: null}; }});
  const [sent] = JSON.parse(given.JOBADABRA_SENT);
  assert.equal(sent.url, 'https://jobs.example.test/obs');
  assert.ok(Date.parse(sent.at) >= before && Date.parse(sent.at) <= Date.now());   // clock: relative as above
});

test('journey: marked Applied here, then a receipt our servers read is applied with that job and time (A189)', async t => {
  const {pull} = await import('../lib/hosted-gmail.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-cloud-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const kept = {hostedSearch: {on: true}};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), path: name => path.join(dir, name), secret: () => '', setSecret: () => {}, userData: dir, dataDir: dir, readText: () => '', writeText: () => {}};
  await localEnv(storage, () => {}, {find: async url => ({url, title: 'SRE', company: 'Acme', status: 'unreviewed'}), setStatus: async () => ({ok: true}), runs: null, wait: async () => {}}).markApplied('https://jobs.example.test/obs');
  let given;
  const call = async (_, route, options = {}) => (route.endsWith('/decisions') && !options.method ? {ok: true, decisions: [{id: '1111222233334444', kind: 'Confirmation received'}]} : {ok: true});
  await pull(storage, {call, runEngine: async (args, env) => { given = env; return {code: 0, stdout: '{"applied": []}'}; }});
  assert.deepEqual(JSON.parse(given.JOBADABRA_SENT).map(each => each.url), ['https://jobs.example.test/obs']);
});

// Why (28 Dec 2026): the owner's backup, imported on a new Mac, brought the settings without the secret store; the first start there took Gmail off Always on, then every hour again.
test('journey: a backup imported on a new Mac leaves Gmail on our servers; a Disconnect there, offline at first, still takes it off', async t => {
  const {forget, keepFresh} = await import('../lib/hosted-gmail.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-new-mac-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const kept = {hostedSearch: {on: true}, alwaysOnGmail: {on: true}};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), path: name => path.join(dir, name), secret: () => ''};
  const site = {connection: true, online: true};
  const call = async (_, route, {method = 'GET'} = {}) => {
    if (!site.online) return {ok: false};
    if (route === '/api/hosted/gmail' && method === 'DELETE') site.connection = false;
    return {ok: true, decisions: []};
  };
  const deps = {readItem: () => '', runEngine: async () => ({code: 0, stdout: '{}'}), call};
  const start = () => { const timers = []; keepFresh(storage, deps, {setTimer: fn => { timers.push(fn); return {}; }}); return timers[0]; };   // the hourly sync
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const hourly = start();
  await settle();
  hourly();
  await settle();
  assert.equal(site.connection, true, 'no key on this Mac is not a Disconnect');
  site.online = false;
  await forget(storage, deps);
  site.online = true;
  start();   // the app was restarted meanwhile
  await settle();
  assert.equal(site.connection, false, 'the Disconnect is still owed after a restart');
});
