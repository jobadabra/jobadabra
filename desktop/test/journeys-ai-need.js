// Apply with an AI that cannot run (owner, 8 Dec 2026, AI switch point 5), registered by journeys.test.js so the shared scenario file stays within its size limit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as aiFree from '../lib/ai-free.js';
import {aiNeed, keepPrevious} from '../lib/ai-needed.js';
import {facts, readiness} from '../lib/plan-readiness.js';
import {createStorage} from '../lib/storage.js';
import * as reset from '../lib/reset.js';

test('scenario: on Built-in AI the API key card is clicked, then Apply: the press answers "the Claude API key is missing" with Built-in AI to go back to; going back needs no sign-in', async () => {
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-need-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiFree: true, aiEngine: 'api'}); storage.setSecret('ANTHROPIC_API_KEY', 'JPF1.inst.tok');
  assert.equal(aiNeed(storage), null, 'Built-in AI runs');
  keepPrevious(storage, 'api'); aiFree.leave(storage, {}); storage.saveSettings({aiEngine: 'api'});   // the card's click (lib/setup-handlers.js setAiEngine)
  assert.deepEqual([aiNeed(storage).needsAi, aiNeed(storage).reason, aiNeed(storage).previous], [true, 'the Claude API key is missing', 'free']);
  assert.equal((await aiFree.start(storage, {})).ok, true, 'Switch back: the kept token, no website call');
  assert.equal(aiNeed(storage), null);
});

// Seen on the owner's Mac, 1 Jan 2027: own Claude Code picked after Built-in AI, whose trial was used up. Apply was refused with "You've used the Built-in AI in your trial".
test("scenario: Built-in AI's trial is used, the person moves to their own Claude Code, then Apply: it starts, no pop-up; back on Built-in AI the line holds again", async () => {
  const {createAppAllowance} = await import('../lib/app-allowance.js');
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-need-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiFree: true, aiEngine: 'cli'});   // the Claude Code card's save: Free's flag stays on
  const told = [];
  const allowance = createAppAllowance({DEMO: false, getLicense: () => ({state: () => ({licensed: false, used: 3, limit: 20, daysLeft: 40, ended: false})}), log() {}, getStorage: () => storage, getTelemetry: () => null, toWindow: (...args) => told.push(args)});
  allowance.getPlan().caps = async () => ({lane: 'free', capped: 'trial', message: 'Trial used.', resetsAt: null});
  assert.deepEqual([await allowance.allowanceGate(), told], [null, []]);
  storage.saveSettings({aiEngine: 'api'});
  assert.equal((await allowance.allowanceGate()).cap, 'trial');
});

// Met live, 30 Dec 2026: an export without keys, imported on a new computer. Built-in AI stayed chosen, its key could not be opened there, and the app said no AI was connected until Built-in AI was pressed again.
test('scenario: on Built-in AI, export without keys, import on another computer, start: Apply asks for no AI, the key is back by itself', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-need-'));
  const sealer = who => ({encrypt: v => `${who}:${v}`, decrypt: v => { if (!v.startsWith(`${who}:`)) throw new Error('sealed for another computer'); return v.slice(who.length + 1); }});
  const old = createStorage(path.join(root, 'old'), sealer('old'));
  old.saveSettings({aiFree: true, aiEngine: 'api', telemetryId: 'made-up-install'}); old.setSecret('ANTHROPIC_API_KEY', 'JPF1.made-up-install.tok');
  const file = await reset.exportTo(old.dir, path.join(root, 'export.tar.gz')), dir = path.join(root, 'new');
  fs.mkdirSync(dir); await reset.stageImport(dir, file); reset.applyPending(dir);
  const storage = createStorage(dir, sealer('new'));
  assert.equal(aiNeed(storage)?.reason, 'no AI is chosen', 'what the person met, with Built-in AI chosen');
  await aiFree.keepKey(storage, {env: {}, fetcher: async () => ({ok: true, json: async () => ({token: 'tok2'})}), later: () => assert.fail('the key came')});
  assert.equal(aiNeed(storage), null);
});

// Owner's manual test, 11 Dec 2026: a job's Apply drafts its kit first (Apply readiness); the kit's AI answer must reach the window's question, not a red toast.
test('scenario: Apply on a job with no kit and no AI ready: the readiness answer carries the question at its top', async () => {
  const {registerApplyHandlers} = await import('../lib/apply-handlers.js');
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-need-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiEngine: 'api'});   // the API key card, no key saved
  const handles = new Map();
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: async () => null, needsNotion: () => null, aiNeeded: () => aiNeed(storage),
    claudeConsent: async () => true, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log: () => {}, here: process.cwd(), storage, toWindow: () => {}, track: () => {}, shell: {},
    prepareKitFor: async () => aiNeed(storage), startClaude: async () => ({ok: true}), getRecipeReporter: () => null, cloud: {},
    applyRunner: {applyOne: async () => ({ok: true}), start: async () => ({ok: true})}});
  const answer = await handles.get('applyReadiness')(null, {url: 'https://jobs.example.com/1', code: 'job-1', title: 'SRE · Acme'}, {say: true});
  assert.deepEqual([answer.needsAi, answer.reason, answer.fix], [true, 'the Claude API key is missing', 'add']);
});

// Owner's screen, 14 Dec 2026: the app, started from a cmux shell, took cmux's `agy` script for Google's Antigravity and said to sign in to a program that was not there.
test('scenario: Antigravity is the AI and only another program\'s `agy` is on this computer: Apply says it is not installed, never "sign in"; with Google\'s program there too, Apply goes on', {skip: process.platform === 'win32' && 'shell scripts named agy are a Mac and Linux thing'}, t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-agy-'));
  t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  const put = (name, content) => { const dir = path.join(home, name); fs.mkdirSync(dir, {recursive: true}); fs.writeFileSync(path.join(dir, 'agy'), content, {mode: 0o755}); return dir; };
  const other = put('cmux', '#!/usr/bin/env bash\n# cmux agy wrapper\nexec "$REAL_AGY" "$@"\n');
  const storage = createStorage(path.join(home, 'data'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiEngine: 'antigravity', antigravity: {path: path.join(other, 'agy'), checkedAt: 'x', login: 'unknown', authenticated: false, failure: 'failed'}});   // the check that ran the wrong program
  const env = {HOME: home, PATH: other};
  const cliState = (family, settings) => readiness(facts(family, {settings, env, platform: 'darwin', home, exists: file => file.startsWith(home) && fs.existsSync(file)}));   // only this folder, never the computer's own programs
  const need = aiNeed(storage, {cliState});
  assert.deepEqual([need.reason, need.fix], ["Antigravity isn't installed on this computer", 'cli']);
  env.PATH = `${other}:${put('google', Buffer.concat([Buffer.from('cffaedfe', 'hex'), Buffer.alloc(64)]))}`;
  storage.saveSettings({antigravity: {checkedAt: 'x', login: 'signed-in', authenticated: true, failure: ''}});
  assert.equal(aiNeed(storage, {cliState}), null);
});

// The owner's bug, 17 Dec 2026 (via coordinator 27): the Gemini key was over its quota and the fill and the batch ran on with nothing said first.
test('scenario: the Gemini key is over its quota: the fill stops at its first AI call, the next fill asks no AI, and Apply is refused up front in the "AI paused" words', async () => {
  const {decidePageKind} = await import('../lib/server-pages.js');
  const {registerApplyHandlers} = await import('../lib/apply-handlers.js');
  const {logTo} = await import('../lib/log.js');
  const {stopReason} = await import('../i18n/ai-stop-words.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-paused-'));
  logTo(dir);
  const storage = createStorage(path.join(dir, 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiEngine: 'gemini'}); storage.setSecret('GEMINI_API_KEY', 'test-key');
  let calls = 0;
  const decide = async () => { calls++; return {error: 'Gemini: your Google API key has no credit left or reached its quota', aiStopped: 'limit'}; };
  const page = {url: 'https://jobs.example.test/acme/1/application', controls: []};
  assert.deepEqual((await decidePageKind(storage, page, {decide, client: null})).aiStopped, {reason: 'limit'});
  assert.deepEqual([(await decidePageKind(storage, page, {decide, client: null})).aiStopped, calls], [{reason: 'limit'}, 1], 'the next fill stops before any AI call');
  assert.equal((await decidePageKind(storage, {...page, retry: true}, {decide, client: null}), calls), 2, 'Try again (a fill on the stopped tab) asks the AI once');
  const handles = new Map();
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: async () => null, needsNotion: () => null, aiNeeded: () => aiNeed(storage),
    claudeConsent: async () => true, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log: () => {}, here: process.cwd(), storage, toWindow: () => {}, track: () => {}, shell: {},
    prepareKitFor: async () => null, startClaude: async () => ({ok: true}), getRecipeReporter: () => null, cloud: {},
    applyRunner: {applyOne: async () => assert.fail('no fill may start'), start: async () => assert.fail('no batch may start')}});
  const start = await handles.get('applyOne')(null, 'https://jobs.example.test/acme/1', {company: 'Acme'});
  assert.deepEqual([start.needsAi, start.reason, start.fix], [true, stopReason({engine: 'gemini', reason: 'limit'}), 'change']);
  const batch = await handles.get('apply')(null, {mode: 'settings', pick: 'fill', n: 3});
  assert.deepEqual([batch.needsAi, batch.reason], [true, start.reason]);
  logTo(path.join(os.tmpdir(), 'jp-ai-paused-off'));
});

// Owner, 17 Dec 2026: "always, no matter where we are in the app/process, as long as we detected this, to pop up this problem to the user, as it's a real blocker".
test('scenario: a background AI call (not Apply) hits the Gemini quota: the window is told once, and the next Apply is refused up front', async t => {
  const {Adapter, AiLimit} = await import('../lib/ai/contract.js');
  const {watchPaused} = await import('../lib/ai-paused.js');
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-anywhere-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiEngine: 'gemini'}); storage.setSecret('GEMINI_API_KEY', 'test-key');
  const told = [];
  t.after(watchPaused(() => storage, {onNew: stop => told.push(stop.reason)}));
  class Background extends Adapter {
    static engine = 'gemini';
    async complete() { throw new AiLimit('Gemini: your Google API key has no credit left or reached its quota', {final: true}); }
  }
  for (const each of [1, 2]) await assert.rejects(new Background().messages.create({model: 'm', max_tokens: 1, messages: [{role: 'user', content: `insight ${each}`}]}));
  assert.deepEqual(told, ['limit'], 'said once for two calls');
  assert.equal(aiNeed(storage)?.needsAi, true, 'the next Apply is refused up front');
});
