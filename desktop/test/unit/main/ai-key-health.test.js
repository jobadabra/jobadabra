// One owner for "does the user's AI key work" (lib/ai-key-health.js; Windows tester on 0.9.2, 3 Nov 2026: Connections said "Connected · Anthropic API key" while every AI step
// failed with 401 "invalid x-api-key"). The adapters report what the provider answered; the verdict is kept per key, so a new key or another engine ends it by itself. Fake keys only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keyHealth, watchKeyHealth} from '../../../lib/ai-key-health.js';
import {aiTrouble} from '../../../lib/ai-needed.js';
import {AnthropicApi} from '../../../lib/ai/anthropic-api.js';
import {OpenAiApi} from '../../../lib/ai/openai-api.js';
import {strictSetSecret} from '../../strict-set-secret.js';

const storage = (secrets = {}) => {
  let settings = {};
  return {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }, secret: name => secrets[name] || '', setSecret: strictSetSecret((name, value) => { secrets[name] = value; })};
};
const refuse = () => ({messages: {create: async () => { throw Object.assign(new Error('401 {"error":{"message":"invalid x-api-key"}}'), {status: 401}); }}});
const accept = () => ({messages: {create: async () => ({content: [{type: 'text', text: 'ok'}], usage: {}})}});
const ask = adapter => adapter.complete({params: {model: 'm', max_tokens: 1, messages: [{role: 'user', content: 'hi'}]}});

test('a 401 on the user\'s own Anthropic key marks it refused (once), a good answer from the same key clears it', async () => {
  const store = storage({ANTHROPIC_API_KEY: 'sk-ant-fake-one'}), told = [];
  const stop = watchKeyHealth(() => store, {onRejected: engine => told.push(engine), now: () => '2026-11-03T02:00:00.000Z'});
  assert.equal(keyHealth(store, 'api').rejected, false, 'nothing heard yet: not refused');
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: refuse()})), /invalid x-api-key/);
  assert.deepEqual(keyHealth(store, 'api'), {rejected: true, engine: 'api', secret: 'ANTHROPIC_API_KEY', at: '2026-11-03T02:00:00.000Z', why: 'refused'});
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: refuse()})));
  assert.deepEqual(told, ['api'], 'the window is told once, not on every failed step');
  assert.ok(!JSON.stringify(store.settings()).includes('fake-one'), 'the key itself is never stored in settings');
  await ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: accept()}));
  assert.equal(keyHealth(store, 'api').rejected, false, 'a good answer from the same key clears it');
  stop();
});

test('pasting a new key, or choosing another engine, ends the verdict with no clearing step', async () => {
  const secrets = {ANTHROPIC_API_KEY: 'sk-ant-fake-one'}, store = storage(secrets);
  const stop = watchKeyHealth(() => store);
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: refuse()})));
  assert.equal(keyHealth(store, 'api').rejected, true);
  assert.equal(keyHealth(store, 'cli').rejected, false, 'Claude Code (your plan) is another engine');
  secrets.ANTHROPIC_API_KEY = 'sk-ant-fake-two';
  assert.equal(keyHealth(store, 'api').rejected, false, 'a different key is not the refused one');
  stop();
});

test('Free AI\'s key and a 429 are not "your key was refused"; an OpenAI 401 is', async () => {
  const store = storage({OPENAI_API_KEY: 'sk-fake-oa'}), told = [];
  const stop = watchKeyHealth(() => store, {onRejected: engine => told.push(engine)});
  await assert.rejects(ask(new AnthropicApi({apiKey: 'JPF1.inst.tok', sdk: refuse()})));
  const limited = {messages: {create: async () => { throw Object.assign(new Error('slow down'), {status: 429}); }}};
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: limited})));
  assert.deepEqual(told, []);
  const openai = new OpenAiApi({apiKey: 'sk-fake-oa', sdk: {responses: {create: async () => { throw Object.assign(new Error('bad key'), {status: 401}); }}}});
  await assert.rejects(openai.create({model: 'm', max_tokens: 5, messages: [{role: 'user', content: 'hi'}]}), /refused the API key/);
  assert.deepEqual(told, ['openai']);
  assert.equal(keyHealth(store, 'openai').rejected, true);
  stop();
});

test('the streaming path (the strategy draft) tells the verdict too, and a second watch replaces the first', async () => {
  const store = storage({ANTHROPIC_API_KEY: 'sk-ant-fake-one'}), told = [];
  watchKeyHealth(() => store, {onRejected: () => told.push('first')});
  const stop = watchKeyHealth(() => store, {onRejected: () => told.push('second')});
  const stream = failing => ({finalMessage: () => (failing ? Promise.reject(Object.assign(new Error('401'), {status: 401})) : Promise.resolve({content: []}))});
  const adapter = failing => new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: {messages: {create: async () => ({}), stream: () => stream(failing)}}});
  const params = {model: 'm', max_tokens: 1, messages: [{role: 'user', content: 'hi'}]};
  await assert.rejects(adapter(true).messages.stream(params).finalMessage());
  assert.deepEqual(told, ['second'], 'one watcher, not two');
  assert.equal(keyHealth(store, 'api').rejected, true);
  await adapter(false).messages.stream(params).finalMessage();
  assert.equal(keyHealth(store, 'api').rejected, false);
  stop();
});

// Owner, 11 Dec 2026: "It could hapen though that API Key has no credits anymore" -> asked: "Yes, next PR (Recommended)": an empty balance counts like a refused key,
// with its own words. Each provider says so in a field, never in the message: Anthropic a 402 billing_error, OpenAI a 429 with code insufficient_quota.
test('a key with no credits left is marked like a refused key, with its own reason, on both providers; a plain 429 is not', async () => {
  const store = storage({ANTHROPIC_API_KEY: 'sk-ant-fake-one', OPENAI_API_KEY: 'sk-fake-oa'}), told = [];
  const stop = watchKeyHealth(() => store, {onRejected: engine => told.push(engine)});
  const empty = {messages: {create: async () => { throw Object.assign(new Error('402 {"type":"error","error":{"type":"billing_error"}}'), {status: 402, type: 'billing_error'}); }}};
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: empty})));
  assert.deepEqual([keyHealth(store, 'api').rejected, keyHealth(store, 'api').why], [true, 'credits']);
  // What the Messages API sends today for an empty balance (Gitar, #4599; anthropic-sdk-typescript#618): a 400 invalid_request_error whose one message says so.
  const store400 = storage({ANTHROPIC_API_KEY: 'sk-ant-fake-two'});
  const stop400 = watchKeyHealth(() => store400);
  const low = {messages: {create: async () => { throw Object.assign(new Error('400 credit'), {status: 400, error: {type: 'error', error: {type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'}}}); }}};
  const bad = {messages: {create: async () => { throw Object.assign(new Error('400 bad'), {status: 400, error: {type: 'error', error: {type: 'invalid_request_error', message: 'max_tokens: must be at least 1'}}}); }}};
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-two', sdk: bad})));
  assert.equal(keyHealth(store400, 'api').rejected, false, 'any other 400 says nothing about the key');
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-two', sdk: low})));
  assert.equal(keyHealth(store400, 'api').why, 'credits');
  stop400();
  const stopAgain = watchKeyHealth(() => store, {onRejected: engine => told.push(engine)});   // a second watch replaced the first: watch store again
  store.saveSettings({aiEngine: 'api'});
  assert.deepEqual(aiTrouble(store, {refused: true}), {reason: 'the Claude API key has no credits left', fix: 'change', engine: 'api', retry: true});
  const quota = (code, status = 429) => new OpenAiApi({apiKey: 'sk-fake-oa', sdk: {responses: {create: async () => { throw Object.assign(new Error('no'), {status, code}); }}}});
  await assert.rejects(quota('rate_limit_exceeded').create({model: 'm', max_tokens: 5, messages: [{role: 'user', content: 'hi'}]}));
  assert.equal(keyHealth(store, 'openai').rejected, false, 'a plain 429 (slow down) says nothing about the key');
  await assert.rejects(quota('insufficient_quota').create({model: 'm', max_tokens: 5, messages: [{role: 'user', content: 'hi'}]}));
  assert.deepEqual([keyHealth(store, 'openai').rejected, keyHealth(store, 'openai').why], [true, 'credits']);
  assert.deepEqual(told, ['api', 'openai']);
  stopAgain();
  stop();
});

test('the same key refused, then out of credits, is told again with the new reason; a good answer clears either', async () => {
  const store = storage({ANTHROPIC_API_KEY: 'sk-ant-fake-one'}), told = [];
  const stop = watchKeyHealth(() => store, {onRejected: engine => told.push(engine)});
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: refuse()})));
  const empty = {messages: {create: async () => { throw Object.assign(new Error('billing'), {status: 402, type: 'billing_error'}); }}};
  await assert.rejects(ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: empty})));
  assert.equal(keyHealth(store, 'api').why, 'credits');
  assert.deepEqual(told, ['api', 'api'], 'a new reason is news; the same one is not');
  await ask(new AnthropicApi({apiKey: 'sk-ant-fake-one', sdk: accept()}));
  assert.equal(keyHealth(store, 'api').rejected, false);
  stop();
});
