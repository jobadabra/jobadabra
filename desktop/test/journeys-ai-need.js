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

test('scenario: on Built-in AI the API key card is clicked, then Apply: the press answers "the Claude API key is missing" with Built-in AI to go back to; going back needs no sign-in', async () => {
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-need-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiFree: true, aiEngine: 'api'}); storage.setSecret('ANTHROPIC_API_KEY', 'JPF1.inst.tok');
  assert.equal(aiNeed(storage), null, 'Built-in AI runs');
  keepPrevious(storage, 'api'); aiFree.leave(storage, {}); storage.saveSettings({aiEngine: 'api'});   // the card's click (lib/setup-handlers.js setAiEngine)
  assert.deepEqual([aiNeed(storage).needsAi, aiNeed(storage).reason, aiNeed(storage).previous], [true, 'the Claude API key is missing', 'free']);
  assert.equal((await aiFree.start(storage, {})).ok, true, 'Switch back: the kept token, no website call');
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
