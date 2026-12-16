// One detector for an AI that stops for good (owner, 17 Dec 2026: "always, no matter where we are in the app/process, as long as we detected this, to pop up this problem").
// Every app AI call runs through an adapter of lib/ai/ (made only there), whose one create() reports a final stop (lib/ai/refusals.js stopHeard); every engine run ends in
// lib/pipeline-run.js, which keeps its AI outcome. The pop-up and the hold read the one record those two feed (lib/ai-paused.js). A new caller that builds its own client
// or runs the engine elsewhere goes red here.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {test} from 'node:test';
import {Adapter, AiLimit, AiUnavailable} from '../../../lib/ai/contract.js';
import {notePaused, watchPaused} from '../../../lib/ai-paused.js';
import {createAppAllowance} from '../../../lib/app-allowance.js';

const root = new URL('../../../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const files = () => execFileSync('git', ['ls-files', 'lib', 'main.js', 'renderer'], {cwd: root, encoding: 'utf8'}).split('\n').filter(file => /\.(js|mjs|cjs)$/.test(file));

test('no file outside lib/ai/ builds an AI adapter or an SDK client: every call goes through client() and its adapter', () => {
  const builds = /new (AnthropicApi|GeminiApi|OpenAiApi|OpenRouterApi|ClaudeCodeCli|CodexCli|AntigravityCli|Anthropic|OpenAI|GoogleGenAI)\(/;
  const found = files().filter(file => !file.startsWith('lib/ai/') && builds.test(read(file)));
  assert.deepEqual(found, [], 'build the client with lib/ai/index.js client(), so its final stops reach the one detector');
});

test('the adapters\' one create() reports a final stop, and the engine\'s runs keep theirs', () => {
  assert.match(read('lib/ai/contract.js'), /stopHeard\(this\.engine, error\)/);
  assert.match(read('lib/pipeline-run.js'), /notePausedSafely\(call\[0\], done\.result\?\.ai/);
});

class Stub extends Adapter {
  static engine = 'gemini';
  constructor(error) { super(); this.error = error; }
  async complete() { throw this.error; }
}

test('a final stop from any call is kept and said once; a busy AI is never a stop', async t => {
  let settings = {aiEngine: 'gemini'};
  const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }}, said = [];
  t.after(watchPaused(() => storage, {onNew: stop => said.push(stop.reason)}));
  await assert.rejects(new Stub(new AiUnavailable('Gemini: HTTP 503 UNAVAILABLE')).messages.create({model: 'm', max_tokens: 1, messages: []}));
  assert.equal(settings.aiPaused, undefined);
  const quota = new AiLimit('Gemini: your Google API key has no credit left or reached its quota', {final: true});
  await assert.rejects(new Stub(quota).messages.create({model: 'm', max_tokens: 1, messages: []}));
  await assert.rejects(new Stub(quota).messages.create({model: 'm', max_tokens: 1, messages: []}));
  assert.deepEqual([settings.aiPaused?.engine, settings.aiPaused?.reason, said], ['gemini', 'limit', ['limit']], 'kept, and said once for two calls');
  notePaused(storage, {engine: 'gemini', answered: 2, stopped: ''});
  assert.equal(settings.aiPaused, null);
});

test('a background call\'s final stop reaches the window\'s pop-up, and a system notification while the app is behind another', async t => {
  let settings = {aiEngine: 'gemini'};
  const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }, secret: () => '', path: name => name}, sent = [], told = [];
  const {watchAiCaps} = createAppAllowance({DEMO: false, getLicense: () => ({state: () => ({licensed: true})}), log() {}, getStorage: () => storage, getTelemetry: () => null, toWindow: (...args) => sent.push(args)});
  watchAiCaps({notify: (title, body) => told.push([title, body]), isFocused: () => false});
  t.after(() => watchPaused(() => null)());   // the watcher ends with the test
  await assert.rejects(new Stub(new AiLimit('Gemini: your Google API key has no credit left or reached its quota', {final: true})).messages.create({model: 'm', max_tokens: 1, messages: []}));
  assert.deepEqual(sent.filter(([name]) => name === 'aiStopped'), [['aiStopped', {engine: 'gemini', reason: 'your Gemini key reached its limit'}]]);
  assert.deepEqual(told, [["The AI isn't working", 'Your Gemini key reached its limit']]);
});

// The owner's live test, 17 Dec 2026 (via fa): "AI paused" came minutes after the stop, at the engine run's end.
test('an engine run\'s stop line keeps the stop the moment it is printed, not at the run\'s end', async () => {
  const {stopHearer} = await import('../../../lib/pipeline-run.js');
  let settings = {aiEngine: 'gemini'};
  const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }};
  const listen = stopHearer(storage);
  listen('Scoring 12 jobs…');
  assert.equal(settings.aiPaused, undefined);
  listen('AI limit reached: Gemini cannot go on (status 429, model gemini-2.5-flash, engine gemini)');
  assert.deepEqual([settings.aiPaused?.engine, settings.aiPaused?.reason], ['gemini', 'limit'], 'kept at once');
  assert.match(read('lib/pipeline-run.js'), /onLine\(readable\(raw\)\); note\(readable\(raw\)\); hear\(readable\(raw\)\)/, 'heard as each line streams');
});
