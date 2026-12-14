// Guard: data and privacy — the main process's side of choosing Google or OpenRouter (owner, 14 Dec 2026): an engine is never saved without its own key, each key is tested
// at its own company only, Always on gets that company's key and the picked model, and Antigravity's check never claims a sign-in it did not see.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {test} from 'node:test';
import {antigravityBinary, verifyAntigravity} from '../../../lib/ai/antigravity-cli.js';
import {aiCheck} from '../../../lib/always-on-test-checks.js';
import {aiTrouble} from '../../../lib/ai-needed.js';
import {payload} from '../../../lib/github.js';
import {registerModelHandlers} from '../../../lib/openrouter-model-handlers.js';
import {facts, readiness} from '../../../lib/plan-readiness.js';

const store = (settings = {}, secrets = {}) => ({settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: name => secrets[name] || '', readText: () => '', path: name => name});

test('Always on gets the chosen company\'s key and the picked model; back on Claude the model is taken away', () => {
  const on = payload(store({aiEngine: 'openrouter', openrouterModel: {id: 'x/y', files: true}}, {OPENROUTER_API_KEY: 'sk-or-test', ANTHROPIC_API_KEY: 'sk-ant-test'}));
  assert.equal(on.variables.JOBADABRA_AI_ENGINE, 'openrouter');
  assert.equal(on.variables.JOBADABRA_OPENROUTER_MODEL, 'x/y');
  assert.equal(on.secrets.OPENROUTER_API_KEY, 'sk-or-test');
  const plan = payload(store({aiEngine: 'antigravity'}, {GEMINI_API_KEY: 'g-test'}));
  assert.equal(plan.variables.JOBADABRA_AI_ENGINE, 'gemini', 'never the program on this computer');
  assert.equal(plan.secrets.GEMINI_API_KEY, 'g-test');
  const back = payload(store({aiEngine: 'api', openrouterModel: {id: 'x/y'}}, {ANTHROPIC_API_KEY: 'sk-ant-test'}));
  assert.ok(back.removed.includes('JOBADABRA_OPENROUTER_MODEL') && !back.variables.JOBADABRA_OPENROUTER_MODEL);
});

test('Always on\'s Test asks the key\'s own company, the key in a header, never in the address', async () => {
  for (const [engine, name, host] of [['gemini', 'GEMINI_API_KEY', 'generativelanguage.googleapis.com'], ['openrouter', 'OPENROUTER_API_KEY', 'openrouter.ai']]) {
    const asked = [];
    const fetcher = async (url, options) => { asked.push({url, options}); return {ok: false, status: 401}; };
    const answer = await aiCheck(store({aiEngine: engine}, {[name]: 'secret-key', ANTHROPIC_API_KEY: 'other'}), {fetcher});
    assert.equal(asked.length, 1);
    assert.equal(new URL(asked[0].url).host, host);
    assert.ok(!asked[0].url.includes('secret-key'));
    assert.match(JSON.stringify(asked[0].options.headers), /secret-key/);
    assert.equal(answer.state, 'failed');
    assert.ok(!answer.line.includes('secret-key'));
  }
});

test('a missing key and a missing program each say so for the new engines', () => {
  assert.match(aiTrouble(store({aiEngine: 'gemini'}, {ANTHROPIC_API_KEY: 'x'})).reason, /Gemini API key is missing/);
  assert.equal(aiTrouble(store({aiEngine: 'openrouter'}, {OPENROUTER_API_KEY: 'x'})), null);
  assert.match(aiTrouble(store({aiEngine: 'antigravity'}), {cliState: family => (family === 'google' ? 'nothing' : 'ready')}).reason, /Antigravity isn't installed/);
});

test('a picked model is saved only when OpenRouter lists it', async () => {
  const handlers = {}, kept = store({aiEngine: 'openrouter'});
  registerModelHandlers({ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage: kept, failed: () => 'no list', list: async () => [{id: 'b/b', name: 'B', files: false}, {id: 'a/a', name: 'A', files: true}]});
  assert.deepEqual((await handlers.openRouterModels()).models.map(one => one.id), ['a/a', 'b/b']);
  assert.deepEqual(await handlers.setOpenRouterModel(null, 'made/up'), {ok: false, error: 'no list'});
  assert.equal(kept.settings().openrouterModel, undefined);
  assert.equal((await handlers.setOpenRouterModel(null, 'b/b')).ok, true);
  assert.deepEqual(kept.settings().openrouterModel, {id: 'b/b', name: 'B', files: false});
  await handlers.setOpenRouterModel(null, '');
  assert.equal(kept.settings().openrouterModel, null);
});

// A stand-in `agy`: it prints one recorded answer and exits; never the real program.
const agy = ({out = '', err = '', code = 0}) => () => {
  const child = Object.assign(new EventEmitter(), {stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill() {}});
  setImmediate(() => { child.stdout.end(out); child.stderr.end(err); setImmediate(() => setImmediate(() => child.emit('close', code))); });
  return child;
};
const run = (file, args, options, done) => done(null, '');
test('Antigravity\'s check: a good answer is ready, "authentication required" is signed out, a spent plan is still signed in, no program is not installed', async () => {
  const good = `${JSON.stringify({event: 'result', result: {status: 'SUCCESS', response: 'OK', usage: {}}})}\n`;
  const state = async (process, binary = () => '/fake/agy') => {
    const kept = store();
    await verifyAntigravity(kept, {binary, run, spawnFn: agy(process)});
    const found = facts('google', {env: {HOME: '/nobody', PATH: ''}, platform: 'linux', exists: file => file === '/fake/agy' && !!binary(), settings: {...kept.settings(), antigravityFile: binary()}});
    return readiness(found);
  };
  assert.equal(await state({out: good}), 'ready');
  assert.equal(await state({err: 'Error: authentication required', code: 1}), 'sign-in');
  assert.equal(await state({err: 'RESOURCE_EXHAUSTED: quota', code: 1}), 'limit');
  assert.equal(await state({err: 'something else', code: 3}), 'check-failed');
  assert.equal(await state({}, () => ''), 'nothing');
});

test('an Antigravity older than 1.2.1 is never asked: the card says to update it, and an updated one is read again', async () => {
  let version = '1.2.0';
  const kept = store(), asked = [], say = (file, args, options, done) => done(null, args[0] === '--version' ? `agy ${version}\n` : '');
  const good = agy({out: `${JSON.stringify({event: 'result', result: {status: 'SUCCESS', response: 'OK', usage: {}}})}\n`});
  const check = () => verifyAntigravity(kept, {binary: () => '/fake/agy-old', run: say, spawnFn: (...args) => { asked.push(args); return good(...args); }});
  assert.equal((await check()).failure, 'too-old');
  assert.equal(asked.length, 0);
  assert.equal(readiness({installed: true, verified: true, failure: 'too-old'}), 'too-old');
  version = '1.5.30';
  assert.deepEqual([(await check()).failure, asked.length], ['', 1]);
});

// Why (14 Dec 2026, owner's screen): started from a cmux shell, the app took cmux's own `agy` script for Google's program and said "We could not check Antigravity just now".
const onMac = {skip: process.platform === 'win32' && 'shell scripts named agy are a Mac and Linux thing'};
const folderWith = (root, name, content) => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'agy'), content, {mode: 0o755});
  return dir;
};
const NATIVE = Buffer.concat([Buffer.from('cffaedfe', 'hex'), Buffer.alloc(64)]);
const CMUX = '#!/usr/bin/env bash\n# cmux agy wrapper - installs cmux hooks and captures launch metadata.\nexport CMUX_AGENT_LAUNCH_KIND="antigravity"\nexec "$REAL_AGY" "$@"\n';
const BREW = '#!/bin/bash\nAGY_CLI_DISABLE_AUTO_UPDATE="true" exec "/opt/homebrew/Caskroom/antigravity-cli/1.5.30,6546581994995712/antigravity" "$@"\n';
test('another program\'s `agy` script is not Antigravity: not installed, and never run; Google\'s program after it on PATH is found', onMac, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-'));
  try {
    const cmux = folderWith(root, 'cmux', CMUX), real = folderWith(root, 'real', NATIVE), brew = folderWith(root, 'brew', BREW);
    const inRoot = file => file.startsWith(root) && fs.existsSync(file);   // never this computer's own agy
    const find = (dirs, chosen = '') => antigravityBinary({HOME: root, PATH: dirs.join(':')}, inRoot, 'darwin', chosen);
    assert.equal(find([cmux]), '');
    assert.equal(find([cmux, real]), path.join(real, 'agy'));
    assert.equal(find([cmux, brew]), path.join(brew, 'agy'), 'Homebrew\'s own wrapper starts Google\'s program');
    assert.equal(find([real], path.join(cmux, 'agy')), path.join(real, 'agy'), 'a chosen wrapper is passed over too');
    const kept = store();
    const never = () => { throw new Error('a foreign agy was started'); };
    await verifyAntigravity(kept, {binary: () => find([cmux]), run: never, spawnFn: never});
    const found = facts('google', {env: {HOME: root, PATH: cmux}, platform: 'darwin', home: root, exists: inRoot, settings: {...kept.settings(), antigravity: {path: path.join(cmux, 'agy'), checkedAt: 'x', login: 'unknown', failure: 'failed'}}});
    assert.equal(readiness(found), 'nothing', 'also over an old check that failed on the wrapper');
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});
