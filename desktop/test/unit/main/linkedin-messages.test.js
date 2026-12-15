// LinkedIn messages, read directly (lib/linkedin-messages.js): on by default once LinkedIn is signed in; reads nothing while off, signed out or paused; the schedule is the app start
// plus every 3 h at a random minute; what was read goes to the engine in a private file deleted at once; the cursor moves only when the engine took everything; a sign-in page is
// told through the one LinkedIn sign-in state; no message text or session in settings or the log. Fakes only: no browser, Keychain, engine or LinkedIn.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {EVERY_MS, FIRST_MS, JITTER_MS, nextDelay, readOnce, startMessages, view} from '../../../lib/linkedin-messages.js';

const SECRET = 'FAKE-LI-AT-messages-0002';
const TEXT = 'Hi Sam, a Platform Engineer role at Zeta: PRIVATE-WORDS-5521';
const NOW = Date.parse('2026-12-15T13:40:00.000Z');

function rig({signed = true, messages = {}, paused = '', session = {li_at: SECRET}, ready = true} = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-li-messages-'));
  const settings = {linkedinJobs: {on: true, login: {state: signed ? 'kept' : 'none', at: 1}, ...(paused ? {pauseUntil: paused} : {})}, ...(messages ? {linkedinMessages: messages} : {})};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), path: name => path.join(folder, name)};
  const logs = [], engine = [], told = [];
  const browser = {ready: () => ready, start: async () => ({}), send: async () => ({})};
  const deps = (read, answer = {code: 0, stdout: 'Updates:\n🤝 Recruiter lead · Zeta — Platform Engineer\n{"handled": 1, "pending": 0, "items": 1}'}) => ({
    browser, read, readSession: () => session, now: () => NOW, port: 1, token: 't', tell: event => told.push(event), log: (...line) => logs.push(line),
    runEngine: async (_, args) => { const file = args[args.indexOf('--items') + 1]; engine.push({args, payload: JSON.parse(fs.readFileSync(file, 'utf8')), mode: fs.statSync(file).mode & 0o777, file}); return typeof answer === 'function' ? answer() : answer; },
  });
  return {storage, settings, logs, engine, told, deps, folder};
}
const conversation = {thread: '2-T9', url: 'https://www.linkedin.com/messaging/thread/2-T9/', name: 'Jane Doe', messages: [{id: 'u1', from: 'Jane Doe', text: TEXT, mine: false}]};
const cursor = {at: 'x', threads: {'2-T9': {sig: 's', last: 'u1'}}, pending: []};

test('on by default once LinkedIn is signed in; the Settings row says every 3 h and the last read, never a message', async () => {
  const r = rig({messages: null});
  assert.deepEqual(view(r.storage), {on: true, active: true, signedIn: true, last: null, okAt: '', everyHours: 3});
  await readOnce(r.storage, r.deps(async () => ({state: 'done', conversations: [conversation], cursor, baseline: false})));
  assert.equal(view(r.storage).last.state, 'done');
  assert.equal(view(r.storage).last.updates, 1);
  assert.doesNotMatch(JSON.stringify(r.settings), /PRIVATE-WORDS|FAKE-LI-AT/);
  assert.doesNotMatch(JSON.stringify(r.logs), /PRIVATE-WORDS|FAKE-LI-AT|Jane/);
});

for (const [why, setup, state] of [['switched off', {messages: {on: false}}, 'off'], ['signed out', {signed: false}, 'no-session'], ['in the shared pause', {paused: new Date(NOW + 3600000).toISOString()}, 'limited'],
  ['no browser yet', {ready: false}, 'no-browser'], ['no session in the Keychain', {session: null}, 'no-session']]) {
  test(`${why}: nothing is read`, async () => {
    const r = rig(setup);
    let reads = 0;
    const last = await readOnce(r.storage, r.deps(async () => { reads++; return {state: 'done'}; }));
    assert.equal(last.state, state);
    assert.equal(reads, 0);
    assert.equal(r.engine.length, 0);
  });
}

test('what was read goes to the engine in a private file, deleted at once; the cursor moves when the engine took it all', async () => {
  const r = rig({messages: {okAt: '2026-12-15T10:40:00.000Z'}});
  await readOnce(r.storage, r.deps(async ({session}) => { assert.equal(session.li_at, SECRET); return {state: 'done', conversations: [conversation], cursor, baseline: false}; }));
  const [{args, payload, mode, file}] = r.engine;
  assert.deepEqual(args.slice(0, 2), ['src.ai.linkedin_messages', '--items']);
  assert.equal(payload.conversations[0].messages[0].text, TEXT, 'the whole text reaches the classifier');
  assert.equal(payload.since, '2026-12-15T10:40:00.000Z');
  if (process.platform !== 'win32') assert.equal(mode, 0o600);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(r.settings.linkedinMessages.cursor, cursor);
});

test('the engine did not take everything (an AI limit, a crash): the cursor stays, so the next read gives the same conversations again', async () => {
  for (const answer of [{code: 0, stdout: '{"handled": 0, "pending": 1, "items": 1}'}, {code: 1, stdout: ''}, () => { throw new Error('engine down'); }]) {
    const r = rig({messages: {cursor: {threads: {}, pending: []}}});
    const last = await readOnce(r.storage, r.deps(async () => ({state: 'done', conversations: [conversation], cursor}), answer));
    assert.equal(last.state, 'failed');
    assert.deepEqual(r.settings.linkedinMessages.cursor, {threads: {}, pending: []});
    assert.equal(fs.existsSync(r.storage.path('linkedin-messages-in.json')), false);
  }
});

test('a sign-in page is told through the one LinkedIn sign-in state; a slow-down pauses every LinkedIn step', async () => {
  const r = rig();
  await readOnce(r.storage, r.deps(async () => ({state: 'signed-out'})));
  assert.deepEqual(r.told, [{event: 'needs-you', why: 'signed-out'}]);
  assert.equal(r.engine.length, 0);
  const until = new Date(NOW + 86400000).toISOString();
  await readOnce(r.storage, r.deps(async () => ({state: 'limited', pauseUntil: until})));
  assert.equal(r.settings.linkedinJobs.pauseUntil, until);
});

test('the schedule: one read 1-4 min after the start, then every 3 h ± 20 min; "Read now" joins a running read; nothing while signed out', async () => {
  const r = rig({messages: {cursor}});
  const timers = [];
  let reads = 0, release;
  const read = () => { reads++; return new Promise(resolve => { release = () => resolve({state: 'done', conversations: [], cursor}); }); };
  const plan = startMessages(r.storage, r.deps(read), {setTimer: (fn, ms) => { timers.push({fn, ms}); return timers.length; }, clearTimer: () => {}, random: () => 0.5});
  assert.ok(timers[0].ms >= FIRST_MS[0] && timers[0].ms <= FIRST_MS[1]);
  timers[0].fn();
  const joined = plan.readNow('you');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  release(); await joined;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(timers[1].ms, EVERY_MS);
  for (const random of [0, 1]) assert.ok(Math.abs(nextDelay(() => random) - EVERY_MS) === JITTER_MS);
  r.settings.linkedinJobs.login.state = 'none';
  timers[1].fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1, 'signed out: the schedule reads nothing');
  plan.stop();
});
