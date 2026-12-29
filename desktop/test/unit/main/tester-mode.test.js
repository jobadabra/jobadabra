// Tester mode (lib/tester-mode.js) and the tester send (lib/feedback-handlers.js sendTesterBug).
// Guard: privacy — a real person's app is never in tester mode, and a tester's bug never reaches the real feedback box (/api/feedback) or its counts.
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {takeTesterKey, testerMode} from '../../../lib/tester-mode.js';
import {registerFeedbackHandlers} from '../../../lib/feedback-handlers.js';

test('a real person\'s app is never in tester mode, whatever the variables say', () => {
  assert.equal(testerMode({}), null);
  assert.equal(testerMode({JOBADABRA_TESTER: 'persona', JOBADABRA_TESTER_KEY: 'k'}), null, 'persona only inside the e2e test app');
  assert.equal(testerMode({JOBADABRA_TESTER: 'desktop-tester', JOBADABRA_TESTER_KEY: 'k'}), null, 'desktop-tester only inside the twin');
  assert.equal(testerMode({JOBADABRA_TESTER: 'persona', JOBADABRA_E2E: '1'}), null, 'no key');
  assert.equal(testerMode({JOBADABRA_TESTER: 'admin', JOBADABRA_TESTER_KEY: 'k', JOBADABRA_E2E: '1', JOBADABRA_TWIN: '1'}), null, 'an unknown word');
  assert.equal(testerMode({JOBADABRA_TESTER: 'persona', JOBADABRA_TESTER_KEY: 'k', JOBADABRA_TWIN: '1'}), null, 'the persona word in a twin');
});

test('the test app and the twin are tester apps', () => {
  assert.deepEqual(testerMode({JOBADABRA_TESTER: 'persona', JOBADABRA_TESTER_KEY: 'k', JOBADABRA_E2E: '1'}), {source: 'persona', key: 'k'});
  assert.deepEqual(testerMode({JOBADABRA_TESTER: 'desktop-tester', JOBADABRA_TESTER_KEY: 'k', JOBADABRA_TWIN: '1'}), {source: 'desktop-tester', key: 'k'});
});

const handlers = {};
const image = {isEmpty: () => false, getSize: () => ({width: 800, height: 500}), resize: () => image, toJPEG: () => Buffer.from('jpeg-bytes')};
const win = {isDestroyed: () => false, webContents: {capturePage: async () => image}};
const app = {getVersion: () => '0.9.12', getLocale: () => 'en-GB', getPath: () => '/nonexistent-userdata'};
const storage = {settings: () => ({theme: 'dark', telemetryId: 'install-aaaa'}), secret: () => '', saveSettings: () => {}, readText: () => '[]'};
const INPUT = {title: 'Phone label', journey: 'J12', severity: 'high', expected: 'typed phone', seen: 'label shown', steps: 'Open Profile\nPress Save'};
const setup = extra => registerFeedbackHandlers({DEMO: false, app, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage, track: () => {}, getWindow: () => win, getPlan: () => ({state: () => ({plan: 'free'})}), jobsOf: async () => ({jobs: []}), ...extra});

test('persona captures retain their own state across later notes and reject unknown tickets', async () => {
  const uploads = [];
  let sessions = [{url: 'https://example.test/first', title: 'First'}];
  setup({tester: () => ({source: 'persona', key: 'k'}), sessionsOf: () => sessions,
    upload: async call => { uploads.push(call); return {ok: true, id: '0123456789abcdef'}; }});
  const first = await handlers.feedbackPrepare({}, 'jobs');
  sessions = [{url: 'https://example.test/second', title: 'Second'}];
  const second = await handlers.feedbackPrepare({}, 'settings');
  assert.ok(first.captureId);
  assert.notEqual(first.captureId, second.captureId);
  assert.equal((await handlers.sendTesterBug({}, {...INPUT, captureId: 'unknown'})).ok, false);
  assert.equal(uploads.length, 0);
  assert.equal((await handlers.sendTesterBug({}, {...INPUT, captureId: first.captureId})).ok, true);
  assert.equal(JSON.parse(uploads[0].files['state.json']).sessions[0].title, 'First');
  assert.equal((await handlers.sendTesterBug({}, {...INPUT, captureId: first.captureId})).ok, false);
  assert.equal((await handlers.sendTesterBug({}, {...INPUT, captureId: second.captureId})).ok, true);
  assert.equal(JSON.parse(uploads[1].files['state.json']).sessions[0].title, 'Second');
});

test('in a person\'s app the tester send refuses, nothing is uploaded and the dialog is told nothing', async () => {
  const uploads = [];
  setup({tester: () => null, upload: async call => { uploads.push(call); return {ok: true}; }});
  assert.equal((await handlers.feedbackPrepare({}, 'actions')).tester, null);
  assert.equal((await handlers.sendTesterBug({}, INPUT)).ok, false);
  assert.equal(uploads.length, 0);
});

test('a tester send files one bundle to the tester route only: no /api/feedback call, a redacted log window, the key only as the bearer', async () => {
  const urls = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { urls.push({url: String(url), init}); return Response.json({ok: true, id: '0123456789abcdef', url: 'https://www.jobadabra.top/admin/bug-bundle/0123456789abcdef'}); };
  try {
    setup({tester: () => ({source: 'persona', key: 'SECRET-KEY'})});
    assert.equal((await handlers.feedbackPrepare({}, 'actions')).tester, 'persona');
    const result = await handlers.sendTesterBug({}, INPUT);
    assert.equal(result.ok, true);
    assert.equal(result.id, '0123456789abcdef');
  } finally { globalThis.fetch = realFetch; }
  assert.equal(urls.length, 1);
  assert.equal(urls[0].url, 'https://www.jobadabra.top/agent/bundle');
  assert.ok(!urls.some(call => call.url.includes('/api/feedback')));
  assert.equal(urls[0].init.headers.Authorization, 'Bearer SECRET-KEY');
  const body = JSON.parse(urls[0].init.body);
  assert.equal(body.source, 'persona');
  assert.ok(!urls[0].init.body.includes('SECRET-KEY'), 'the key travels only in the header');
  assert.deepEqual(body.report.steps, ['Open Profile', 'Press Save']);
  assert.match(body.files['app.jpg'], /^data:image\/jpeg;base64,/);
  assert.match(body.files['logs.txt'], /== Support state ==\nversion: 0\.9\.12/);
  assert.equal(JSON.parse(body.files['env.json']).appVersion, '0.9.12');
});

test('a report without expected and seen, or with a bad severity, is refused before anything leaves; demo mode sends nothing', async () => {
  const uploads = [];
  setup({tester: () => ({source: 'persona', key: 'k'}), upload: async call => { uploads.push(call); return {ok: true}; }});
  await handlers.feedbackPrepare({}, '');
  assert.equal((await handlers.sendTesterBug({}, {...INPUT, expected: ''})).ok, false);
  assert.equal((await handlers.sendTesterBug({}, {...INPUT, severity: 'urgent'})).ok, false);
  assert.equal((await handlers.sendTesterBug({}, {...INPUT})).ok, true);
  assert.equal(uploads.length, 1);
  setup({DEMO: true, tester: () => ({source: 'persona', key: 'k'}), upload: async call => { uploads.push(call); return {ok: true}; }});
  assert.equal((await handlers.sendTesterBug({}, INPUT)).ok, false);
  assert.equal(uploads.length, 1);
});

test('in a tester app the real feedback send refuses even if the dialog fell back to the person form; a second tester send needs a new open', async () => {
  const urls = [], realFetch = globalThis.fetch;
  globalThis.fetch = async url => { urls.push(String(url)); return Response.json({ok: true, id: '0123456789abcdef', url: 'u'}); };
  try {
    setup({tester: () => ({source: 'persona', key: 'k'})});
    await handlers.feedbackPrepare({}, '');
    const real = await handlers.sendFeedback({}, 'words', '', {screenshot: true, logs: true});
    assert.equal(real.ok, false);
    assert.equal(urls.length, 0, 'nothing reached /api/feedback');
    assert.equal((await handlers.sendTesterBug({}, INPUT)).ok, true);
    assert.match((await handlers.sendTesterBug({}, INPUT)).error, /Open Send feedback first/);
  } finally { globalThis.fetch = realFetch; }
});

test('the launcher\'s key leaves the process environment once, so a Claude session or CLI the app spawns cannot inherit it', () => {
  const env = {JOBADABRA_TESTER: 'persona', JOBADABRA_E2E: '1', JOBADABRA_TESTER_KEY: 'SECRET'};
  takeTesterKey(env);
  assert.equal(env.JOBADABRA_TESTER_KEY, undefined);
  assert.equal(testerMode(env), null, 'an environment copy without the key is not tester mode (the held key is only for process.env)');
});

test('the held key still makes the twin a tester app after it leaves process.env', () => {
  const saved = {...process.env};
  try {
    Object.assign(process.env, {JOBADABRA_TESTER: 'desktop-tester', JOBADABRA_TWIN: '1', JOBADABRA_TESTER_KEY: 'SECRET'});
    takeTesterKey(process.env);
    assert.equal(process.env.JOBADABRA_TESTER_KEY, undefined);
    assert.equal(testerMode()?.key, 'SECRET');
  } finally { for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name]; Object.assign(process.env, saved); }
});

test('a desktop tester send leaves a finding the issue text is built from: the owner\'s scenario, an employer typed on the Jobs screen with no session open, never reaches the issue', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const {bodyOf, findingOf: issueFinding} = await import('../../../e2e/lib/tester-issue.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tester-finding-'));
  try {
    const upload = async () => ({ok: true, id: '0123456789abcdef', url: 'https://www.jobadabra.top/admin/bug-bundle/0123456789abcdef'});
    const jobsOf = async () => ({jobs: [{url: 'https://x.test/job', company: 'Acme Corp', title: 'Senior Designer'}]});
    setup({app: {...app, getPath: () => home}, upload, jobsOf, sessionsOf: () => [], tester: () => ({source: 'persona', key: 'k'})});
    await handlers.feedbackPrepare({}, 'actions');
    assert.equal((await handlers.sendTesterBug({}, INPUT)).ok, true);
    assert.ok(!fs.existsSync(path.join(home, 'tester-findings')), 'a persona send leaves no file');
    setup({app: {...app, getPath: () => home}, upload, jobsOf, sessionsOf: () => [], tester: () => ({source: 'desktop-tester', key: 'k'})});
    await handlers.feedbackPrepare({}, 'jobs');
    const result = await handlers.sendTesterBug({}, {...INPUT, title: 'Acme Co listed twice', seen: 'Acme Corp row says Senior Designer twice'});
    assert.equal(result.filing, undefined);
    const file = JSON.parse(fs.readFileSync(path.join(home, 'tester-findings', '0123456789abcdef.json'), 'utf8'));
    const issue = [issueFinding(file).title, issueFinding(file).detail, bodyOf(file)].join('\n');
    assert.ok(!/acme|senior designer/i.test(issue), `no employer or title in the issue: ${issue}`);
  } finally { fs.rmSync(home, {recursive: true, force: true}); }
});

test('the e2e app takes the key from the harness\'s file and deletes it; a person\'s app never reads one', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-tester-')), 'tester');
  fs.writeFileSync(file, 'file-key');
  const person = {JOBADABRA_TESTER: 'persona', JOBADABRA_TESTER_KEY_FILE: file};
  takeTesterKey(person);
  assert.equal(person.JOBADABRA_TESTER_KEY_FILE, undefined);
  assert.equal(fs.existsSync(file), true, 'not the e2e app: left alone');
  const saved = {...process.env};
  try {
    Object.assign(process.env, {JOBADABRA_TESTER: 'persona', JOBADABRA_E2E: '1', JOBADABRA_TESTER_KEY_FILE: file});
    takeTesterKey(process.env);
    assert.equal(testerMode()?.key, 'file-key');
    assert.equal(process.env.JOBADABRA_TESTER_KEY, undefined, 'and it does not stay where a spawned CLI inherits it');
    assert.equal(fs.existsSync(file), false);
  } finally { for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name]; Object.assign(process.env, saved); }
});
