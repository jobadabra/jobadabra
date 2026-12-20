// AI setup and the CV import (lib/plan-handlers.js, lib/setup-handlers.js) as the window presses them, on a fake computer with stand-in installers and AI: the one start and end each attempt reports (lib/flow-health.js).
// Guard: privacy — no key, file name, CV text or provider sentence leaves the computer, only a step and a code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, test} from 'node:test';
import vm from 'node:vm';
import {FLOWS, startFlowHealth} from '../../../lib/flow-health.js';
import {registerSetupHandlers} from '../../../lib/setup-handlers.js';
import {me} from '../../../lib/server-contact.js';
import {createStorage} from '../../../lib/storage.js';
import * as viewCache from '../../../lib/view-cache.js';

const HOME = 'C:\\Users\\sam', CLI = `${HOME}\\.local\\bin\\claude.exe`, KEY = 'sk-ant-sam-not-a-real-key';
const CV = {name: 'Sam Example', summary: 'Nurse.', links: [], jobs: [{company: 'Acme', roles: [{title: 'Nurse', period: '2024 – Present', place: 'Bern', bullets: ['Cared.']}]}], education: []};
const ended = result => () => ({cancel() {}, done: Promise.resolve(result)});

/** What was reported, as text, without the random attempt id: its 8 letters once held "sam" by chance (13 Dec 2026, Windows). */
const words = sent => JSON.stringify(sent.map(item => ({...item, attempt: ''})));
/** `install` is the installer's stand-in, `login` what the CLI says after a sign-in, `reply()` the provider's answer to any request, `pick` the file chosen in the dialog. */
function world(t, {install = ended({ok: true, reason: ''}), login = {authenticated: true, login: 'signed-in'}, reply = () => { throw new Error('no network in this test'); }, pick, has = [CLI], reachNet, renderDocx, bytes = '%PDF sam'} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-cv-flow-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const name of ['JOBADABRA_E2E', 'JOBADABRA_SMOKE']) { const before = process.env[name]; delete process.env[name]; t.after(() => { if (before !== undefined) process.env[name] = before; }); }
  t.mock.method(globalThis, 'fetch', async () => reply());
  const storage = createStorage(path.join(dir, 'app'), {encrypt: value => value, decrypt: value => value});
  const handlers = new Map(), sent = [];
  let finished;
  const over = new Promise(resolve => { finished = resolve; });
  startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.60', record: (_kind, fields) => { sent.push(fields); if (fields.act === 'end') finished(); }, track: () => {}, setTimer: () => null, clearTimer: () => {}});
  const picked = pick && path.join(dir, pick);
  if (picked) fs.writeFileSync(picked, bytes);
  registerSetupHandlers({storage, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, handleImportant: () => {}, toWindow: () => {}, track: () => {}, getWindow: () => null, syncCv: () => {}, renderDocx,
    dialog: {showOpenDialog: async () => ({canceled: !picked, filePaths: picked ? [picked] : []})}, shell: {openExternal() {}},
    plan: {pc: {platform: 'win32', env: {USERPROFILE: HOME, LOCALAPPDATA: `${HOME}\\AppData\\Local`, APPDATA: `${HOME}\\AppData\\Roaming`, ProgramFiles: 'C:\\Program Files', PATH: ''}, home: HOME, registry: () => [], exists: file => has.includes(file), list: () => [], read: () => { throw new Error('ENOENT'); }}, platform: 'win32', runVersion: async () => '2.1.7',
      verifyFns: {claude: async () => storage.saveSettings({claudeCode: {checkedAt: 'x', ...login}})}, startFn: install, reachNet}});
  return {storage, sent, over, invoke: (name, ...args) => handlers.get(name)(null, ...args),
    told: () => sent.map(item => [item.flow, item.route, item.act, ...(item.act === 'end' ? [item.outcome, item.step, item.reason || ''] : [])])};
}
const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
afterEach(() => startFlowHealth(null));

test('Install: ok, cancelled, and each failure with its own code', async t => {
  const cases = [[{ok: true, reason: ''}, ['ok', 'install', '']], [{ok: false, reason: 'cancelled'}, ['cancelled', 'install', '']],
    [{ok: false, reason: 'not-found'}, ['failed', 'install', 'not-found']], [{ok: false, reason: 'failed'}, ['failed', 'install', 'offline'], {isOnline: () => false}]];
  for (const [result, end, reachNet] of cases) {
    const w = world(t, {install: ended(result), reachNet});
    await w.invoke('planInstall', 'claude');
    assert.deepEqual(w.told(), [['ai', 'claude', 'start'], ['ai', 'claude', 'end', ...end]]);
  }
});

test('no winget: the official Git page opens, the person\'s turn and not a failure', async t => {
  const w = world(t, {install: ended({ok: false, reason: 'not-found'})});
  assert.equal((await w.invoke('planInstall', 'git')).reason, 'opened-page');
  assert.deepEqual(w.told().at(-1), ['ai', 'git', 'end', 'handoff', 'install', 'opened-page']);
});

test('a press while another one runs is refused and is no attempt of its own', async t => {
  let release;
  const w = world(t, {install: () => ({cancel() {}, done: new Promise(resolve => { release = resolve; })})});
  const first = w.invoke('planInstall', 'claude');
  assert.equal((await w.invoke('planInstall', 'openai')).reason, 'busy');
  assert.equal((await w.invoke('planSignIn', 'claude')).reason, 'busy');
  release({ok: true, reason: ''});
  await first;
  assert.deepEqual(w.told().map(row => row[1]), ['claude', 'claude']);
});

test('Sign in: the CLI\'s own answer decides, so a page that closed without a sign-in is a failure', async t => {
  const good = world(t);
  await good.invoke('planSignIn', 'claude');
  assert.deepEqual(good.told().at(-1), ['ai', 'claude', 'end', 'ok', 'verify', '']);
  const out = world(t, {login: {authenticated: false, login: 'signed-out', failure: 'signed-out'}});
  await out.invoke('planSignIn', 'claude');
  assert.deepEqual(out.told().at(-1), ['ai', 'claude', 'end', 'failed', 'verify', 'sign-in']);
  const none = world(t, {has: []});
  assert.equal((await none.invoke('planSignIn', 'claude')).reason, 'unsupported');
  assert.deepEqual(none.told().at(-1), ['ai', 'claude', 'end', 'failed', 'sign-in', 'unsupported']);
});

test('a typed key: works, or refused by the provider (the person\'s to correct); the key never leaves in a report', async t => {
  const list = {data: [], has_more: false, first_id: null, last_id: null};
  const good = world(t, {reply: () => json(200, list)});
  assert.deepEqual(await good.invoke('checkAnthropic', KEY), {ok: true});
  assert.deepEqual(good.told().at(-1), ['ai', 'anthropic-key', 'end', 'ok', 'verify', '']);
  const bad = world(t, {reply: () => json(401, {error: {type: 'authentication_error', message: 'invalid key sam'}})});
  assert.match((await bad.invoke('checkAnthropic', KEY)).error, /This key was rejected/);
  assert.deepEqual(bad.told().at(-1), ['ai', 'anthropic-key', 'end', 'handoff', 'verify', 'refused']);
  assert.ok(!words(bad.sent).includes('sam'));
});

test('a PDF: the window has its name at once, the attempt ends when the CV was read', async t => {
  const w = world(t, {pick: 'Sam Example.pdf', reply: () => json(200, {id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify(CV)}], usage: {input_tokens: 1, output_tokens: 1}})});
  w.storage.setSecret('ANTHROPIC_API_KEY', KEY);
  assert.equal(await w.invoke('chooseCv'), 'Sam Example.pdf');
  await w.over;
  assert.deepEqual(w.told(), [['cv', 'pdf', 'start'], ['cv', 'pdf', 'end', 'ok', 'read', '']]);
  assert.ok(!/sam/i.test(words(w.sent)), 'no file name, no CV');
});

test('a CV the AI could not read is a failure with its code; with no AI chosen yet the person goes on', async t => {
  const refused = world(t, {pick: 'cv.pdf', reply: () => json(401, {error: {type: 'authentication_error', message: 'sam'}})});
  refused.storage.setSecret('ANTHROPIC_API_KEY', KEY);
  await refused.invoke('chooseCv'); await refused.over;
  assert.deepEqual(refused.told().at(-1), ['cv', 'pdf', 'end', 'failed', 'read', 'refused']);
  const none = world(t, {pick: 'cv.pdf'});
  assert.equal(await none.invoke('chooseCv'), 'cv.pdf');
  await none.over;
  assert.deepEqual(none.told().at(-1), ['cv', 'pdf', 'end', 'handoff', 'read', 'no-ai']);
});

test('a Word file that cannot be drawn fails at convert, and the window still hears it; closing the dialog is no attempt', async t => {
  const w = world(t, {pick: 'cv.docx', renderDocx: async () => ({pdf: ''})});
  await assert.rejects(w.invoke('chooseCv'));
  assert.deepEqual(w.told().at(-1), ['cv', 'docx', 'end', 'failed', 'convert', 'failed']);
  const closed = world(t);
  assert.equal(await closed.invoke('chooseCv'), null);
  assert.deepEqual(closed.sent, []);
});

// Codex on #5009: the import kept the Word file's name for the PDF drawn from it, so a field for Word files only took that PDF as a Word document and the real one was never looked at.
test('a Word CV picked here reaches a form as a .pdf that is a PDF and a .docx that is the picked file; the window keeps the name the person gave', async t => {
  const bytes = fs.readFileSync(path.join(import.meta.dirname, '../../fixtures/cv-docx/classic.docx'));
  const w = world(t, {pick: 'Sam Example.docx', bytes, renderDocx: async () => ({pdf: Buffer.from('%PDF-1.7 drawn')})});
  viewCache.remember(w.storage, 'contact', {contact: {first_name: 'Sam'}});   // no store is read
  assert.equal(await w.invoke('chooseCv'), 'Sam Example.docx');
  await w.over;
  assert.equal(w.storage.settings().cvName, 'Sam Example.docx', 'what the screens show');
  const {resume} = await me(w.storage, 'https://jobs.example.test/1');
  assert.deepEqual([resume.name, resume.word.name], ['Sam Example.pdf', 'Sam Example.docx']);
  assert.match(Buffer.from(resume.data, 'base64').toString(), /^%PDF/);
  assert.deepEqual(Buffer.from(resume.word.data, 'base64'), bytes);
  // The field's own question, as the extension asks it (extension/page/read-back.js takes); that the first file it takes goes in: app-core/test/upload-file-type.test.js.
  const page = {window: {}, document: {}};
  vm.runInNewContext(fs.readFileSync(new URL('../../../../extension/page/read-back.js', import.meta.url), 'utf8'), page);
  const taken = accept => [resume, resume.word].find(file => page.window.__jobadabraReadBack.takes({getAttribute: () => accept}, file.name, file.type))?.name;
  for (const accept of ['.doc,.docx', resume.word.type]) assert.equal(taken(accept), 'Sam Example.docx', accept);
  for (const accept of ['', '.pdf', '.pdf,.docx', 'application/pdf']) assert.equal(taken(accept), 'Sam Example.pdf', accept);
});

test('every state a sign-in can end in has its own reason', () => {
  for (const state of ['nothing', 'elsewhere', 'app-only', 'broken', 'checking', 'needs-git', 'check-failed', 'sign-in']) assert.ok(FLOWS.ai.reasons.includes(state), state);
});
