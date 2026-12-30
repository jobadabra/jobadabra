// Free AI on the app side (lib/ai-free.js): the install's own token becomes the Anthropic key, the SDKs follow our website, an own key leaves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {apply, isFreeKey, keepKey, migrate, start, stop, FREE_BASE, RETRY_MS} from '../../../lib/ai-free.js';
import * as reset from '../../../lib/reset.js';
import {createStorage} from '../../../lib/storage.js';
import {keyless} from '../../keyless-ai.js';
import {strictSetSecret} from '../../strict-set-secret.js';

const storage = (settings = {}) => { let s = settings; const secrets = {};
  return {settings: () => s, saveSettings: p => { s = {...s, ...p}; }, setSecret: strictSetSecret((n, v) => { secrets[n] = v; }), secret: n => secrets[n], secrets,
    keepUnopened: () => {}, readText: () => '', writeText: () => {}, dir: '/tmp/none'}; };
const site = (seen = []) => async (url, init) => { seen.push({url, body: JSON.parse(init.body)}); return Response.json({ok: true, token: 'tok123'}); };

test('start: no key or account; mints the install token, keeps JPF1.<install>.<token> and points the SDKs at the website', async () => {
  const env = {}, seen = [], st = storage();
  assert.deepEqual(await start(st, env, site(seen)), {ok: true});
  assert.equal(seen[0].url, 'https://www.jobadabra.top/api/install-token');
  assert.equal(seen[0].body.purpose, 'ai');
  assert.match(st.secrets.ANTHROPIC_API_KEY, /^JPF1\..+\.tok123$/);
  assert.ok(isFreeKey(st.secrets.ANTHROPIC_API_KEY));
  assert.equal(env.ANTHROPIC_BASE_URL, FREE_BASE);
  assert.equal(st.settings().aiFree, true);
});

test('start fails in words when the website cannot be reached, and leaves the engine alone', async () => {
  const env = {}, st = storage({aiEngine: 'cli'});
  const result = await start(st, env, async () => { throw new Error('offline'); });
  assert.equal(result.ok, false); assert.match(result.error, /Built-in AI could not start/);
  assert.equal(st.settings().aiEngine, 'cli'); assert.equal(env.ANTHROPIC_BASE_URL, undefined);
});

test('start: Free is the Anthropic API engine, whatever engine was picked before', async () => {
  for (const before of ['cli', 'codex', 'openai', 'api', undefined]) {
    const st = storage({aiEngine: before});
    assert.deepEqual(await start(st, {}, site()), {ok: true});
    assert.equal(st.settings().aiEngine, 'api', `was ${before}`);
  }
});

test('an install that had the $1 credit moves to Free at start-up; one that did not is left alone', async () => {
  const old = storage({aiTrial: true, aiEngine: 'api'}); old.setSecret('ANTHROPIC_API_KEY', 'JP1.old.key');
  assert.deepEqual(await migrate(old, {}, site()), {ok: true, moved: true});
  assert.match(old.secrets.ANTHROPIC_API_KEY, /^JPF1\./); assert.equal(old.settings().aiTrial, false);
  const plain = storage({aiEngine: 'api'});
  assert.deepEqual(await migrate(plain, {}, site()), {ok: true, moved: false});
  assert.equal(plain.secrets.ANTHROPIC_API_KEY, undefined);
});

// 29 Dec 2026 (owner's computer): an import without keys brought a Built-in AI key sealed for another computer; nothing made a new one and the app said "AI is not connected".
const sealer = computer => ({encrypt: value => `${computer}:${value}`, decrypt: sealed => { if (!sealed.startsWith(`${computer}:`)) throw new Error('cannot decrypt'); return sealed.slice(computer.length + 1); }});
const imported = (settings, names = ['ANTHROPIC_API_KEY']) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-imported-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
  fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify(Object.fromEntries(names.map(name => [name, 'other-computer:JPF1.old.tok']))));
  return createStorage(dir, sealer('this-computer'));
};

test('start-up renews the Built-in AI key this computer cannot read (an import without keys)', async () => {
  const env = {}, seen = [], st = imported({aiFree: true, aiEngine: 'api'}, ['ANTHROPIC_API_KEY', 'JOBADABRA_TRIAL_KEY']);
  assert.equal(st.secret('ANTHROPIC_API_KEY'), '');
  assert.deepEqual(await migrate(st, env, site(seen)), {ok: true, moved: true});
  assert.equal(seen.length, 1);
  assert.match(st.secret('ANTHROPIC_API_KEY'), /^JPF1\..+\.tok123$/);
  assert.equal(env.ANTHROPIC_BASE_URL, FREE_BASE);
});

test('start-up leaves a readable key, another chosen AI and an own-key install alone', async () => {
  const seen = [];
  const readable = imported({aiFree: true, aiEngine: 'api'}); readable.setSecret('ANTHROPIC_API_KEY', 'JPF1.mine.tok');
  for (const st of [readable, imported({aiFree: true, aiEngine: 'cli'}), imported({aiEngine: 'api'})]) assert.deepEqual(await migrate(st, {}, site(seen)), {ok: true, moved: false});
  assert.deepEqual(seen, []);
  assert.equal(readable.secret('ANTHROPIC_API_KEY'), 'JPF1.mine.tok');
});

// The waits are collected instead of slept: run() fires the oldest one.
const timers = () => { const waits = [], due = [];
  return {waits, due, later: (fn, ms) => { waits.push(ms); due.push(fn); }, run: () => due.shift()()}; };
const offline = async () => { throw new Error('offline'); };

test('offline at start-up: the key is asked for again, further apart each time, and the window is told once when it comes', async () => {
  const st = imported({aiFree: true, aiEngine: 'api'}), clock = timers();
  let online = false, told = 0;
  const fetcher = async (...args) => (online ? site()(...args) : offline());
  await keepKey(st, {env: {}, fetcher, later: clock.later, renewed: () => { told += 1; }});
  for (let n = 0; n < RETRY_MS.length; n++) await clock.run();
  assert.deepEqual(clock.waits, [...RETRY_MS, RETRY_MS.at(-1)]);
  assert.equal(st.secret('ANTHROPIC_API_KEY'), ''); assert.equal(told, 0);
  online = true;
  await clock.run();
  assert.match(st.secret('ANTHROPIC_API_KEY'), /^JPF1\./);
  assert.equal(told, 1); assert.equal(clock.due.length, 0);
});

test('the retry stops when the person picks another AI, and asks nothing more', async () => {
  const st = imported({aiFree: true, aiEngine: 'api'}), clock = timers(), seen = [];
  await keepKey(st, {env: {}, fetcher: offline, later: clock.later});
  st.saveSettings({aiEngine: 'cli'});
  await clock.run();
  await keepKey(st, {env: {}, fetcher: site(seen), later: clock.later});
  assert.equal(clock.due.length, 0); assert.deepEqual(seen, []);
});

test('an own key saved, or another AI picked, while the website is asked is never overwritten', async () => {
  for (const meanwhile of [st => { st.setSecret('ANTHROPIC_API_KEY', 'sk-ant-own'); stop(st, {}); }, st => st.saveSettings({aiEngine: 'codex'})]) {
    const st = imported({aiFree: true, aiEngine: 'api'});
    const slow = async (...args) => { meanwhile(st); return site()(...args); };
    assert.equal((await migrate(st, {}, slow)).moved, false);
    assert.ok(!/^JPF1\./.test(st.secret('ANTHROPIC_API_KEY')));
  }
});

// Codex on #5450: the choice made after start-up wins, on both of the app's own paths (a key lost in an import, and the old $1 credit).
const PATHS = {
  'a key lost in an import': () => imported({aiFree: true, aiEngine: 'api'}),
  'the old $1 credit': () => { const st = imported({aiTrial: true, aiEngine: 'api'}, []); st.setSecret('ANTHROPIC_API_KEY', 'JP1.old.key'); return st; },
};
const CHOICES = {
  'another AI picked': st => st.saveSettings({aiEngine: 'cli'}),
  // As setup-handlers.js setSecret: the key is saved, then Free AI is left.
  'an own key entered': st => { st.setSecret('ANTHROPIC_API_KEY', 'sk-ant-own'); stop(st, {}); },
};
const kept = st => ({engine: st.settings().aiEngine, free: !!st.settings().aiFree, key: st.secret('ANTHROPIC_API_KEY')});
for (const [path_, build] of Object.entries(PATHS)) for (const [what, choose] of Object.entries(CHOICES)) {
  test(`${path_}, offline at start-up, then ${what}: back online, their choice stays and nothing is asked`, async () => {
    const st = build(), clock = timers(), seen = [];
    let online = false;
    await keepKey(st, {env: {}, fetcher: async (...args) => (online ? site(seen)(...args) : offline()), later: clock.later});
    assert.equal(clock.due.length, 1, 'positive control: a further try is waiting');
    choose(st); const theirs = kept(st);
    online = true;
    await clock.run();
    assert.deepEqual(kept(st), theirs); assert.deepEqual(seen, []); assert.equal(clock.due.length, 0);
  });
  test(`${path_}: ${what} while the website is asked wins, and no further try is set`, async () => {
    const st = build(), clock = timers();
    let theirs;
    await keepKey(st, {env: {}, fetcher: async (...args) => { choose(st); theirs = kept(st); return site()(...args); }, later: clock.later, renewed: () => assert.fail('nothing was changed')});
    assert.deepEqual(kept(st), theirs); assert.equal(clock.due.length, 0);
  });
}

test('the value this computer cannot open is put aside, and the own key kept aside stays as it was', async () => {
  const st = imported({aiFree: true, aiEngine: 'api'}, ['ANTHROPIC_API_KEY', 'ANTHROPIC_OWN_KEY']);
  const sealed = () => JSON.parse(fs.readFileSync(st.path('secrets.json'), 'utf8'));
  const before = sealed();
  await migrate(st, {}, site());
  assert.equal(sealed().__unopened_ANTHROPIC_API_KEY, before.ANTHROPIC_API_KEY);
  assert.equal(sealed().ANTHROPIC_OWN_KEY, before.ANTHROPIC_OWN_KEY);
});

test('a real export without keys, imported on another computer, gets its key at the next start', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-move-'));
  const old = createStorage(path.join(root, 'old'), sealer('old-computer'));
  old.saveSettings({aiFree: true, aiEngine: 'api', telemetryId: 'made-up-install'});
  old.setSecret('ANTHROPIC_API_KEY', 'JPF1.made-up-install.tok');
  const file = await reset.exportTo(old.dir, path.join(root, 'export.tar.gz'));
  const dir = path.join(root, 'new');
  fs.mkdirSync(dir);
  await reset.stageImport(dir, file);
  assert.equal(reset.applyPending(dir).imported, true);
  const st = createStorage(dir, sealer('new-computer'));
  assert.equal(st.secret('ANTHROPIC_API_KEY'), '');
  await keepKey(st, {env: {}, fetcher: site(), later: () => assert.fail('no retry: the key came')});
  assert.equal(st.secret('ANTHROPIC_API_KEY'), 'JPF1.made-up-install.tok123');
});

test('an install that still has only the old setting goes through Free AI at once (no gap before the move)', () => {
  const env = {};
  apply({aiTrial: true}, env);
  assert.equal(env.ANTHROPIC_BASE_URL, FREE_BASE);
});

test('stop (own key saved) and apply at start-up restore Anthropic directly', () => {
  const env = {ANTHROPIC_BASE_URL: FREE_BASE}, st = storage({aiFree: true});
  stop(st, env);
  assert.equal(st.settings().aiFree, false);
  assert.equal(env.ANTHROPIC_BASE_URL, undefined);
  apply({aiFree: true}, env);
  assert.equal(env.ANTHROPIC_BASE_URL, FREE_BASE);
});

test('the end-to-end journey sends the app\'s own AI calls to its test proxy, and only the journey does', () => {
  const env = {JOBADABRA_E2E: '1', JOBADABRA_E2E_AI_BASE_URL: 'http://127.0.0.1:9'};
  apply({}, env);
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:9');
  apply({aiFree: true}, env);
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:9');   // the proxy wins over Free AI in a test run
  const real = {JOBADABRA_E2E_AI_BASE_URL: 'http://127.0.0.1:9'};   // the variable alone (no JOBADABRA_E2E) changes nothing
  apply({}, real);
  assert.equal(real.ANTHROPIC_BASE_URL, undefined);
});

// 26 Oct 2026: CI runs on Free AI through a relay on the runner; the wizard e2e pressed "Check and save" with the relay's JPF1 key and the key field refuses
// anything but sk-ant- (beta 40261885119, wizard red). The journey now presses the Free card, and the app takes the relay's key instead of asking the website.
test('the end-to-end journey\'s Free card takes the relay\'s key and never asks the website; outside the journey the variable changes nothing', async () => {
  const env = {JOBADABRA_E2E: '1', JOBADABRA_E2E_FREE_AI_KEY: 'JPF1.ci-e2e-1.tok', JOBADABRA_E2E_AI_BASE_URL: 'http://127.0.0.1:9'}, st = storage({aiEngine: 'cli'});
  const asked = [];
  assert.deepEqual(await start(st, env, async url => { asked.push(url); throw new Error('the website was asked'); }), {ok: true});
  assert.deepEqual(asked, []);
  assert.equal(st.secrets.ANTHROPIC_API_KEY, 'JPF1.ci-e2e-1.tok');
  assert.equal(st.settings().aiFree, true); assert.equal(st.settings().aiEngine, 'api');
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:9');   // the journey's proxy, which forwards to the relay
  const seen = [], real = storage();
  assert.deepEqual(await start(real, {JOBADABRA_E2E_FREE_AI_KEY: 'JPF1.ci-e2e-1.tok'}, site(seen)), {ok: true});   // no JOBADABRA_E2E: a user's start
  assert.equal(seen.length, 1); assert.match(real.secrets.ANTHROPIC_API_KEY, /\.tok123$/);
});

// #1017: Free is stored as engine 'api', so pressing the API key card changed nothing and chosen() stayed 'free'. 8 Dec 2026 (owner): that fix deleted Free's token on a click
// and Apply said "Choose your AI first"; now leave keeps the token (TRIAL_KEY) and the slot takes the person's own key back (test/unit/main/ai-switch.test.js).
test('leave: the API key card on Free leaves it and keeps its token; the slot is empty, or takes back an own key kept aside', async () => {
  const {chosen} = await import('../../../renderer/ai-engine-view.js');
  const {leave, OWN_KEY, TRIAL_KEY} = await import('../../../lib/ai-free.js');
  const st = storage({aiFree: true, aiEngine: 'api'}); st.setSecret('ANTHROPIC_API_KEY', 'JPF1.inst.tok');
  assert.equal(leave(st, {}), true);
  assert.equal(chosen(st.settings(), false), 'api');
  assert.equal(st.secret('ANTHROPIC_API_KEY'), '');
  assert.equal(st.secret(TRIAL_KEY), 'JPF1.inst.tok');
  const kept = storage({aiFree: true, aiEngine: 'api'}); kept.setSecret('ANTHROPIC_API_KEY', 'JPF1.inst.tok'); kept.setSecret(OWN_KEY, 'sk-ant-own');
  assert.equal(leave(kept, {}), true);
  assert.equal(kept.secret('ANTHROPIC_API_KEY'), 'sk-ant-own');
  assert.equal(kept.secret(TRIAL_KEY), 'JPF1.inst.tok');
});

test('leave keeps the person\'s own key, and does nothing when Free is off', async () => {
  const {leave} = await import('../../../lib/ai-free.js');
  const own = storage({aiFree: true, aiEngine: 'api'}); own.setSecret('ANTHROPIC_API_KEY', 'sk-ant-own');
  leave(own, {}); assert.equal(own.secret('ANTHROPIC_API_KEY'), 'sk-ant-own');
  const off = storage({aiEngine: 'api'}); assert.equal(leave(off, {}), false);
});

test('Settings: an install that had Claude Code picked presses Free AI and it stays on; the API key card leaves it and keeps its token (#1017; 8 Dec 2026)', async t => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const {registerSetupHandlers} = await import('../../../lib/setup-handlers.js');
  const {createStorage} = await import('../../../lib/storage.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-free-sticks-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const saved = {e2e: process.env.JOBADABRA_E2E, key: process.env.JOBADABRA_E2E_FREE_AI_KEY};
  process.env.JOBADABRA_E2E = '1'; process.env.JOBADABRA_E2E_FREE_AI_KEY = 'JPF1.inst.tok';   // the relay key: no website call
  t.after(() => { for (const [name, value] of [['JOBADABRA_E2E', saved.e2e], ['JOBADABRA_E2E_FREE_AI_KEY', saved.key]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  const st = createStorage(dir, {encrypt: value => value, decrypt: value => value});
  st.saveSettings({aiEngine: 'cli'});
  const handlers = new Map();
  registerSetupHandlers({storage: st, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, handleImportant: () => {}, toWindow: () => {}});
  const invoke = (name, ...args) => handlers.get(name)(null, ...args);
  assert.equal((await invoke('startFreeAi')).ok, true);
  await invoke('setAiEngine', 'api', {free: true});   // what the Free card sends next (renderer/pages/ai-engine.js pick)
  assert.equal(st.settings().aiFree, true, 'Free stays on');
  assert.equal(st.secret('ANTHROPIC_API_KEY'), 'JPF1.inst.tok');
  keyless(st, 'api');   // the API key card, as clicked before 11 Dec 2026 (setAiEngine now refuses it without a key)
  assert.equal(st.settings().aiFree, false);
  assert.equal(st.secret('ANTHROPIC_API_KEY'), '');
  assert.equal(st.secret('JOBADABRA_TRIAL_KEY'), 'JPF1.inst.tok', 'kept for Undo');
});
