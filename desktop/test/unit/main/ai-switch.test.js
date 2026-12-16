// The AI switch on the main side (lib/setup-handlers.js setAiEngine / useAiEngine, lib/ai-free.js): a card click switches, no switch deletes the AI left behind (so Undo is
// instant), and Undo back to an API key tests it with one call first. Plays the owner's 17 Nov → 8 Dec 2026 case: on Free AI, the API key card was clicked, Free's token was deleted, and Apply said "Choose your AI first".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {registerSetupHandlers} from '../../../lib/setup-handlers.js';
import {createStorage} from '../../../lib/storage.js';
import {keysOf, ready} from '../../../lib/ai/index.js';
import {TRIAL_KEY} from '../../../lib/ai-free.js';
import {chosen} from '../../../renderer/ai-engine-view.js';
import {registerApplyHandlers} from '../../../lib/apply-handlers.js';
import {pipelineVariables} from '../../../lib/claude-code.js';
import {aiNeed, cliStates, needFields} from '../../../lib/ai-needed.js';
import {keyless} from '../../keyless-ai.js';

function app(t, settings = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-switch-'));
  const saved = {e2e: process.env.JOBADABRA_E2E, key: process.env.JOBADABRA_E2E_FREE_AI_KEY, fetch: globalThis.fetch};
  process.env.JOBADABRA_E2E = '1'; process.env.JOBADABRA_E2E_FREE_AI_KEY = 'JPF1.inst.tok';   // the relay key: the first Free start never asks the website
  const asked = [];
  globalThis.fetch = async url => { asked.push(String(url)); throw new Error('no network in this test'); };
  t.after(() => {
    fs.rmSync(dir, {recursive: true, force: true});
    globalThis.fetch = saved.fetch;
    for (const [name, value] of [['JOBADABRA_E2E', saved.e2e], ['JOBADABRA_E2E_FREE_AI_KEY', saved.key]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  });
  const storage = createStorage(dir, {encrypt: value => value, decrypt: value => value});
  storage.saveSettings(settings);
  const handlers = new Map();
  registerSetupHandlers({storage, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, handleImportant: () => {}, toWindow: () => {}});
  const invoke = (name, ...args) => handlers.get(name)(null, ...args);
  const aiReady = () => ready(storage.settings(), keysOf(storage));   // the gate Apply asks (lib/kit-handlers.js aiReady)
  return {storage, invoke, aiReady, asked};
}

test('17 Nov case: on Free AI, the API key card is clicked with no key: Free is left but its token is kept; Undo brings Free back with no website call and Apply runs again', async t => {
  const {storage, invoke, aiReady, asked} = app(t, {aiEngine: 'cli'});
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  assert.equal(chosen(storage.settings(), false), 'free');
  assert.ok(aiReady());
  keyless(storage, 'api');   // the API key card's click (renderer/pages/ai-engine.js pick)
  assert.equal(chosen(storage.settings(), false), 'api');
  assert.equal(aiReady(), false, 'no key: the window\'s guard asks before the person leaves');
  assert.equal(storage.secret(TRIAL_KEY), 'JPF1.inst.tok', 'Free\'s token is kept, never deleted');
  // A bad key typed: the one test call refuses it, nothing is saved.
  storage.saveSettings({anthropicKeyTest: 'reject'});
  assert.equal((await invoke('checkAnthropic', 'sk-ant-bad')).ok, false);
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), '');
  // Undo / "Switch back to Built-in AI": instant, without asking the website again.
  delete process.env.JOBADABRA_E2E_FREE_AI_KEY;
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  assert.deepEqual(asked, []);
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), 'JPF1.inst.tok');
  assert.equal(chosen(storage.settings(), false), 'free');
  assert.ok(aiReady(), 'Apply does not say "Choose your AI first"');
});

test('a key that works switches to it; going back to Free AI is instant (no website call) and the own key is kept for the way back', async t => {
  const {storage, invoke, aiReady, asked} = app(t);
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  storage.saveSettings({anthropicKeyTest: 'accept'});
  assert.equal((await invoke('checkAnthropic', 'sk-ant-own')).ok, true);
  await invoke('saveSecret', 'ANTHROPIC_API_KEY', 'sk-ant-own');
  keyless(storage, 'api');
  assert.equal(chosen(storage.settings(), true), 'api');
  assert.equal(storage.secret(TRIAL_KEY), 'JPF1.inst.tok', 'Free\'s token kept while the own key is in use');
  delete process.env.JOBADABRA_E2E_FREE_AI_KEY;   // from now on a Free start would have to ask the website: it must not need to
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  assert.deepEqual(asked, []);
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), 'JPF1.inst.tok');
  assert.equal(chosen(storage.settings(), false), 'free');
  const back = await invoke('useAiEngine', 'api');   // the kept own key, tested once, back in use
  assert.equal(back.ok, true);
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), 'sk-ant-own');
  assert.equal(chosen(storage.settings(), true), 'api');
  assert.ok(aiReady());
});

test('"Use API key" with a kept key that no longer works: refused with why, the AI in use stays', async t => {
  const {storage, invoke} = app(t);
  storage.saveSettings({anthropicKeyTest: 'accept'});
  await invoke('saveSecret', 'ANTHROPIC_API_KEY', 'sk-ant-own');
  keyless(storage, 'api');
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  storage.saveSettings({anthropicKeyTest: 'reject'});
  const used = await invoke('useAiEngine', 'api');
  assert.equal(used.ok, false); assert.match(used.error, /rejected/);
  assert.equal(chosen(storage.settings(), true), 'free');
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), 'JPF1.inst.tok');
});

test('Undo to an OpenAI key that was never saved is refused; Claude Code chosen and back keeps Free\'s token', async t => {
  const {storage, invoke} = app(t);
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  assert.equal((await invoke('useAiEngine', 'openai')).ok, false);
  assert.equal(chosen(storage.settings(), false), 'free');
  assert.equal((await invoke('useAiEngine', 'cli')).ok, true);
  assert.equal(chosen(storage.settings(), false), 'cli');
  delete process.env.JOBADABRA_E2E_FREE_AI_KEY;
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), 'JPF1.inst.tok');
});

// Point 5 (owner, 8 Dec 2026): Apply with an AI that cannot run answers the reason and the AI to go back to; the window asks, and Switch back runs the same press again.
function applyHandlers(storage, {prepareKitFor = async () => ({})} = {}) {
  const handles = new Map(), opened = [];
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: async () => null, needsNotion: () => null, aiNeeded: () => aiNeed(storage),
    claudeConsent: async () => true, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log: () => {}, here: process.cwd(), storage, toWindow: () => {}, track: () => {}, shell: {},
    prepareKitFor, startClaude: async () => ({ok: true}), getRecipeReporter: () => null, cloud: {},
    applyRunner: {applyOne: async (_storage, url) => { opened.push(url); return {ok: true}; }, start: async () => ({ok: true})}});
  return {press: (...args) => handles.get('applyOne')(null, ...args), batch: options => handles.get('apply')(null, options), ready: job => handles.get('applyReadiness')(null, job, {say: true}), opened};
}

// Owner's manual test, 11 Dec 2026 (practice app): a job's Apply first drafts its kit (Apply readiness); with no AI ready the kit's gate answered needsAi inside `kit`, the window only
// lifts a top-level needsAi (preload.cjs), so the row showed "Apply did not start" instead of the question.
test('a job\'s Apply that drafts its kit first asks the same question: the kit\'s AI answer rises to the top of the readiness answer', async t => {
  const {storage} = app(t, {aiEngine: 'cli'});
  const real = cliStates.of; cliStates.of = () => 'ready'; t.after(() => { cliStates.of = real; });
  keyless(storage, 'api');   // an install that saved the API key card with no key before 11 Dec (setAiEngine refuses it now)
  const apply = applyHandlers(storage, {prepareKitFor: async () => aiNeed(storage)});   // the kit's own gate (lib/kit-handlers.js noAi)
  const answer = await apply.ready({url: 'https://jobs.example.com/1', code: 'job-1', title: 'SRE · Acme'});
  assert.deepEqual([answer.needsAi, answer.reason, answer.fix, answer.previous], [true, 'the Claude API key is missing', 'add', 'cli']);
});

test('17 Nov case from Apply: on Free AI, the API key card is clicked, then Apply: the reason and "back to Built-in AI" come back; after Switch back the same Apply runs', async t => {
  const {storage, invoke} = app(t, {aiEngine: 'cli'});
  await invoke('useAiEngine', 'free');
  keyless(storage, 'api');   // the API key card's click, no key saved
  const apply = applyHandlers(storage);
  const refused = await apply.press('https://jobs.example.com/1', {title: 'SRE'});
  assert.deepEqual({needsAi: refused.needsAi, reason: refused.reason, previous: refused.previous, error: refused.error},
    {needsAi: true, reason: 'the Claude API key is missing', previous: 'free', error: "Your AI isn't working yet: The Claude API key is missing."});
  assert.deepEqual([refused.fix, refused.engine, refused.retry], ['add', 'api', false], 'the button: "Add Claude API key"; no Try again with no key saved');
  assert.deepEqual(apply.opened, [], 'nothing was opened');
  assert.equal((await apply.batch({mode: 'settings'})).needsAi, true, 'a batch asks the same');
  assert.equal((await invoke('useAiEngine', refused.previous)).ok, true);   // Switch back to Built-in AI: its kept token, no sign-in
  assert.equal((await apply.press('https://jobs.example.com/1', {title: 'SRE'})).ok, true);
  assert.deepEqual(apply.opened, ['https://jobs.example.com/1']);
});

test('the AI to go back to is the last one that could run; none is offered when nothing ran before', async t => {
  const {storage, invoke} = app(t, {});
  const real = cliStates.of; cliStates.of = () => 'ready'; t.after(() => { cliStates.of = real; });   // never the machine's own Claude Code
  assert.deepEqual([aiNeed(storage).reason, aiNeed(storage).previous], ['no AI is chosen', '']);
  await invoke('setAiEngine', 'cli');
  assert.equal(aiNeed(storage), null, 'Claude Code checked and signed in: the press goes on');
  keyless(storage, 'openai');
  assert.deepEqual([aiNeed(storage).reason, aiNeed(storage).previous, aiNeed(storage).fix], ['the OpenAI API key is missing', 'cli', 'add']);
  keyless(storage, 'api');   // from a key-less OpenAI: still back to Claude Code, never to an AI that could not run
  assert.equal(aiNeed(storage).previous, 'cli');
});

// Gitar on #4586: the Focus and leads tasks copied only reason and previous, so their question offered "Choose your AI" for a missing key.
test('a task that adds the question to its own answer carries every field: the fix, the engine and Try again', async t => {
  const {storage, invoke} = app(t, {});
  const real = cliStates.of; cliStates.of = () => 'ready'; t.after(() => { cliStates.of = real; });
  await invoke('setAiEngine', 'cli');
  keyless(storage, 'openai');
  const {ok: _ok, error: _error, ...fields} = aiNeed(storage);
  assert.deepEqual(needFields(storage), fields);
  assert.deepEqual([fields.fix, fields.engine, fields.retry, fields.previous], ['add', 'openai', false, 'cli']);
  await invoke('setAiEngine', 'cli');
  assert.deepEqual(needFields(storage), {}, 'the AI can run: nothing to add');
});

test('a key the provider refused does not stop a press (Apply never stopped on that verdict), and is never the AI to go back to', async t => {
  const {storage} = app(t, {aiEngine: 'api'});
  storage.setSecret('ANTHROPIC_API_KEY', 'sk-ant-api03-refused');
  const {fingerprint} = await import('../../../lib/ai-key-health.js');
  storage.saveSettings({aiKeyRejected: {engine: 'api', fp: fingerprint('sk-ant-api03-refused'), at: '2026-12-09T00:00:00.000Z'}});
  assert.equal(aiNeed(storage), null, 'the e2e app of #4569: a placeholder key the stand-in refused; Apply still opens the job');
  keyless(storage, 'openai');
  assert.equal(aiNeed(storage).previous, '', 'the refused key is not offered as the way back');
});

test('Claude Code or Codex that cannot run stops the press with Try again (owner, 10 Dec 2026: "I paid my codex/claude subscription. Try again"); after the plan works, Try again runs it', async t => {
  const {storage, invoke} = app(t, {});
  let state = 'ready';
  const real = cliStates.of; cliStates.of = family => (family === 'claude' ? state : 'ready'); t.after(() => { cliStates.of = real; });
  await invoke('useAiEngine', 'free');
  await invoke('setAiEngine', 'cli');
  const apply = applyHandlers(storage);
  for (const [now, reason] of [['limit', "Claude Code can't run: sign in, or your plan has run out"], ['sign-in', "Claude Code can't run: sign in, or your plan has run out"], ['nothing', "Claude Code isn't installed on this computer"]]) {
    state = now;
    const held = await apply.press('https://jobs.example.com/2', {});
    assert.deepEqual([held.needsAi, held.reason, held.fix, held.engine, held.retry, held.previous], [true, reason, 'cli', 'cli', true, 'free'], now);
  }
  state = 'ready';   // the person paid or signed in; Try again checked the plan (renderer/pages/ai-needed-ask.js) and the press runs again
  assert.equal((await apply.press('https://jobs.example.com/2', {})).ok, true);
  state = 'checking';   // never checked yet: the run's own check speaks, the press is not held
  assert.equal(aiNeed(storage), null);
});

// Owner, 11 Dec 2026: "It should be not possible to save the AI settings, without AI key being set".
test('an API key AI is never saved without its key: setAiEngine refuses it and the AI in use stays', async t => {
  const {storage, invoke} = app(t, {aiEngine: 'cli'});
  await assert.rejects(async () => invoke('setAiEngine', 'api'), /key/i);
  await assert.rejects(async () => invoke('setAiEngine', 'openai'), /key/i);
  assert.equal(storage.settings().aiEngine, 'cli');
  storage.setSecret('ANTHROPIC_API_KEY', 'sk-ant-test');
  assert.equal((await invoke('setAiEngine', 'api')).aiEngine, 'api', 'with its key saved first, it is saved');
});

test('Antigravity, then Claude Code, then a restart: the next run gets Claude Code and nothing of Antigravity', async t => {
  const {storage, invoke} = app(t, {antigravity: {path: '/fake/agy'}, claudeCode: {path: '/fake/claude', authenticated: true}});
  const nextRun = () => pipelineVariables(createStorage(storage.dir, {encrypt: value => value, decrypt: value => value}).settings());   // a new storage reads the files, as a restarted app does
  await invoke('setAiEngine', 'antigravity');
  assert.equal(nextRun().JOBADABRA_AI_ENGINE, 'antigravity');
  await invoke('setAiEngine', 'cli');
  assert.deepEqual(nextRun(), {JOBADABRA_AI_ENGINE: 'cli', JOBADABRA_CLAUDE_BIN: '/fake/claude'});
});

// Coordinator 27, 17 Dec 2026: a person who fixed the paused AI (credit added, a new key) is not held out for the stop's hour.
test('a paused AI is asked again at once after Save in Settings, the same AI or another, or a new key for it', async t => {
  const paused = () => ({aiPaused: {engine: 'gemini', reason: 'limit', at: '2026-12-17T10:00:00.000Z'}});
  const {storage, invoke} = app(t, {aiEngine: 'gemini', ...paused()});
  const now = Date.parse('2026-12-17T10:10:00.000Z');   // ten minutes into the stop's hour
  storage.setSecret('GEMINI_API_KEY', 'AIzaTestKey0000000000000000000000000000');
  assert.equal(aiNeed(storage, {now})?.needsAi, true, 'held: Apply is refused');
  await invoke('saveSecret', 'OPENAI_API_KEY', 'sk-test-0000000000000000000000000000');
  assert.equal(storage.settings().aiPaused?.engine, 'gemini', 'another AI\'s key changes nothing');
  await invoke('saveSecret', 'GEMINI_API_KEY', 'AIzaTestKey1111111111111111111111111111');
  assert.equal(storage.settings().aiPaused, null, 'a new key for the paused AI clears it');
  assert.equal(aiNeed(storage, {now}), null, 'and Apply goes on');
  storage.saveSettings(paused());
  await invoke('setAiEngine', 'gemini');
  assert.equal(storage.settings().aiPaused, null, 'Save on the same AI clears it');
  assert.equal(aiNeed(storage, {now}), null);
});

// The owner's live test, 17 Dec 2026 (via fa): after a switch to the Built-in AI the "AI paused" bar of the Gemini key stayed.
test('a switch to the Built-in AI ends the other AI\'s kept stop', async t => {
  const {storage, invoke} = app(t, {aiEngine: 'gemini', aiPaused: {engine: 'gemini', reason: 'limit', at: '2026-12-17T10:00:00.000Z'}});
  assert.equal((await invoke('useAiEngine', 'free')).ok, true);
  assert.equal(storage.settings().aiPaused, null);
});

