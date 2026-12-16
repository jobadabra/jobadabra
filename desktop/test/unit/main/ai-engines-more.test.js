// The Google and OpenRouter engines behind the app's AI contract: Gemini API (fake fetch), Antigravity (fake `agy`), OpenRouter (fake SDK and fake fetch).
// No network, no key, no real CLI. Also the family rule: no engine of a new family ever runs on, or falls back to, the person's Claude key.
// The shared contract (one request, one response shape) is ai-contract.test.js.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';

import * as ai from '../../../lib/ai/index.js';
import {AiError, AiLimit, AiUnavailable, requestFrom, usage as usageOf} from '../../../lib/ai/contract.js';
import {CliAdapter} from '../../../lib/ai/cli-base.js';
import {Antigravity, agyEnv, antigravityBinary, pickModel} from '../../../lib/ai/antigravity-cli.js';
import {GeminiApi, body, checkGeminiKey} from '../../../lib/ai/gemini-api.js';
import {OpenRouterApi, checkOpenRouterKey, listModels} from '../../../lib/ai/openrouter-api.js';
import {familyModel, priceOf} from '../../../lib/ai/models.js';
import {NAMES, familyOfEngine} from '../../../lib/ai/names.js';
import {onKeyVerdict} from '../../../lib/ai/refusals.js';
import {codexEnv} from '../../../lib/ai/codex-cli.js';
import {cleanEnv} from '../../../lib/ai/claude-code-cli.js';
import * as claudeCode from '../../../lib/claude-code.js';
import * as windowNames from '../../../renderer/ai-name.js';

const SCHEMA = {type: 'object', required: ['summary'], properties: {summary: {type: 'string'}, list: {type: 'array', maxItems: 2, items: {type: 'string'}}}};
const PDF = {type: 'document', source: {type: 'base64', media_type: 'application/pdf', data: 'JVBERi0='}};
const PNG = {type: 'image', source: {type: 'base64', media_type: 'image/png', data: 'cG5n'}};
const ask = (content = 'x', extra = {}) => ({model: 'claude-haiku-5-5', max_tokens: 100, messages: [{role: 'user', content}], ...extra});
const json = {output_config: {format: {type: 'json_schema', schema: SCHEMA}}};
const store = (settings, secrets = {}) => ({settings: () => settings, secret: name => secrets[name] || ''});

// ---------- Gemini API ----------
const good = (text = 'ok', extra = {}) => Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text}]}}], usageMetadata: {}, ...extra});
const refusal = (status, error) => Response.json({error: {code: status, ...error}}, {status});
function gemini(...answers) {
  const sent = [], waits = [];
  const fetch = async (url, options) => { sent.push({url, headers: options.headers, body: options.body && JSON.parse(options.body)}); const next = answers.length > 1 ? answers.shift() : answers[0]; return next instanceof Error ? Promise.reject(next) : next.clone(); };
  return {sent, waits, fetch, client: new GeminiApi({apiKey: 'g-key', fetch, env: {}, sleep: async ms => { waits.push(ms); }})};
}

test('Gemini: the request it sends: key in a header only, system, PDF and picture inline, schema, tier model and thinking, nothing stored', async () => {
  const {client, sent} = gemini(good('{"summary":"done"}'));
  await client.messages.create({...ask([PDF, PNG, {type: 'text', text: 'Read.'}]), model: 'claude-opus-5-5', system: 'Be brief.', ...json});
  const [call] = sent;
  assert.equal(call.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-carbon:generateContent');
  assert.equal(call.headers['x-goog-api-key'], 'g-key');
  assert.doesNotMatch(call.url + JSON.stringify(call.body), /g-key/);
  assert.deepEqual(call.body.systemInstruction, {parts: [{text: 'Be brief.'}]});
  assert.deepEqual(call.body.contents, [{role: 'user', parts: [{inlineData: {mimeType: 'application/pdf', data: 'JVBERi0='}}, {inlineData: {mimeType: 'image/png', data: 'cG5n'}}, {text: 'Read.'}]}]);
  const config = call.body.generationConfig;
  assert.equal(config.responseFormat.text.mimeType, 'APPLICATION_JSON');
  assert.deepEqual(config.responseFormat.text.schema.required, ['summary']);
  assert.deepEqual(config.thinkingConfig, {thinkingLevel: 'high'});
  assert.ok(config.maxOutputTokens > 100, 'thinking counts towards the cap: headroom');
  const search = body(requestFrom({...ask(), tools: [{type: 'web_search_20250305', max_uses: 2}], messages: [{role: 'user', content: 'a'}, {role: 'assistant', content: 'b'}]}), {env: {}});
  assert.deepEqual(search.tools, [{google_search: {}}]);
  assert.deepEqual(search.contents.map(one => one.role), ['user', 'model']);
});

test('Gemini: thoughts are not the answer, usage split, refusals and cut-offs, an answer that is not JSON', async () => {
  const usageMetadata = {promptTokenCount: 100, cachedContentTokenCount: 40, candidatesTokenCount: 5, thoughtsTokenCount: 7};
  const answer = await gemini(Response.json({modelVersion: 'gemini-4-hydrogen', usageMetadata, candidates: [{finishReason: 'STOP', content: {parts: [{text: 'hm', thought: true}, {text: 'yes'}]}}]})).client.messages.create(ask());
  assert.equal(answer.content[0].text, 'yes');
  assert.deepEqual([answer.usage.input_tokens, answer.usage.cache_read_input_tokens, answer.usage.output_tokens, answer.usage.model], [60, 40, 12, 'gemini-3.5-flash-lite']);
  const stop = async reply => (await gemini(Response.json(reply)).client.messages.create(ask('x', json))).stop_reason;
  assert.equal(await stop({candidates: [{finishReason: 'MAX_TOKENS', content: {parts: [{text: '{"su'}]}}]}), 'max_tokens');
  assert.equal(await stop({candidates: [{finishReason: 'SAFETY'}]}), 'refusal');
  assert.equal(await stop({promptFeedback: {blockReason: 'PROHIBITED_CONTENT'}}), 'refusal');
  await assert.rejects(gemini(good('no json')).client.messages.create(ask('x', json)), AiError);
  await assert.rejects(gemini(Response.json({})).client.messages.create(ask()), AiError);
});

test('Gemini: errors are the contract\'s; a busy answer is asked again a few times, waiting what Google says; a refused key is told once and never shown', async () => {
  const heard = [], off = onKeyVerdict(verdict => heard.push([verdict.engine, verdict.ok, verdict.why]));
  try {
    const fails = async (answer, check) => { const one = gemini(answer); await assert.rejects(one.client.messages.create(ask()), error => { assert.doesNotMatch(error.message, /g-key/); return check(error); }); return one; };
    await fails(refusal(400, {status: 'INVALID_ARGUMENT', message: 'API key not valid g-key', details: [{reason: 'API_KEY_INVALID'}]}), error => error instanceof AiLimit && error.final);
    await fails(refusal(401, {status: 'UNAUTHENTICATED'}), error => error instanceof AiLimit && error.final);
    assert.deepEqual(heard, [['gemini', false, 'refused'], ['gemini', false, 'refused']]);
    const bad = await fails(refusal(400, {status: 'INVALID_ARGUMENT', message: 'bad schema'}), error => error instanceof AiError && !(error instanceof AiLimit));
    assert.equal(bad.sent.length, 1, 'a bad request is not asked again');
    const daily = await fails(refusal(429, {status: 'RESOURCE_EXHAUSTED', details: [{violations: [{quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier'}]}]}), error => error instanceof AiLimit);
    assert.equal(daily.sent.length, 1, 'a day\'s quota does not come back in seconds');
    const busy = await fails(refusal(503, {status: 'UNAVAILABLE'}), error => error instanceof AiUnavailable);
    assert.equal(busy.sent.length, 3);
    await fails(new TypeError('fetch failed'), error => error instanceof AiUnavailable);
    const again = gemini(refusal(429, {details: [{retryDelay: '3s'}]}), good('back'));
    assert.equal((await again.client.messages.create(ask())).content[0].text, 'back');
    assert.deepEqual(again.waits, [3000]);
    await assert.rejects(new GeminiApi({env: {}}).messages.create(ask()), error => error instanceof AiLimit && /Gemini API key/.test(error.message));
  } finally { off(); }
});

test('Gemini streams like the Anthropic SDK (the strategy draft\'s progress bar); a stream cut before its end is an error', async () => {
  const chunk = (text, extra = {}) => `data: ${JSON.stringify({candidates: [{content: {parts: [{text}]}, ...extra}], usageMetadata: {promptTokenCount: 5, candidatesTokenCount: 2}})}\r\n\r\n`;
  const full = chunk('{"summary":') + chunk('"é"}', {finishReason: 'STOP'});
  const bytes = new TextEncoder().encode(full), at = full.indexOf('é') + 1;   // cut inside the é: the bytes are joined before they are read
  const streamed = new ReadableStream({start(c) { c.enqueue(bytes.slice(0, at)); c.enqueue(bytes.slice(at)); c.close(); }});
  const sent = [], seen = [];
  const client = new GeminiApi({apiKey: 'k', env: {}, fetch: async url => { sent.push(url); return new Response(streamed); }});
  const stream = client.messages.stream(ask('x', json)).on('text', (_, snapshot) => seen.push(snapshot));
  const answer = await stream.finalMessage();
  assert.match(sent[0], /:streamGenerateContent\?alt=sse$/);
  assert.deepEqual(seen, ['{"summary":', '{"summary":"é"}']);
  assert.deepEqual(JSON.parse(answer.content[0].text), {summary: 'é'});
  assert.equal(await stream.finalMessage(), answer, 'asked twice, run once');
  await assert.rejects(new GeminiApi({apiKey: 'k', env: {}, fetch: async () => new Response(chunk('x'))}).messages.stream(ask()).finalMessage(), AiUnavailable);
});

test('Gemini and OpenRouter key checks are free reads, never a generation; a refused key throws with its status', async () => {
  const seen = [];
  await checkGeminiKey('k', {fetch: async (url, options) => { seen.push([url, options.method || 'GET']); return Response.json({models: []}); }});
  await checkOpenRouterKey('k', {fetch: async (url, options) => { seen.push([url, options.method || 'GET']); return Response.json({data: {}}); }});
  assert.deepEqual(seen, [['https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', 'GET'], ['https://openrouter.ai/api/v1/key', 'GET']]);
  await assert.rejects(checkGeminiKey('k', {fetch: async () => refusal(400, {details: [{reason: 'API_KEY_INVALID'}]})}), error => error.status === 401);
  await assert.rejects(checkOpenRouterKey('k', {fetch: async () => refusal(401, {})}), error => error.status === 401);
});

// ---------- OpenRouter ----------
const orAnswer = {model: 'anthropic/claude-haiku-5.5', stop_reason: 'end_turn', content: [{type: 'text', text: 'hi'}], usage: {input_tokens: 10, output_tokens: 5, cost: 0.0123}};
const openrouter = (reply, options = {}) => {
  const sent = [];
  const sdk = {messages: {create: async params => { sent.push(params); if (reply instanceof Error) throw reply; return structuredClone(reply); }, stream: params => { sent.push(params); return {finalMessage: async () => structuredClone(reply)}; }}};
  return {sent, client: new OpenRouterApi({apiKey: 'or-key', sdk, env: {}, ...options})};
};

test('OpenRouter: the caller\'s request as written (caching marks, PDF), its own model ids, only providers that keep nothing; the real cost comes back', async () => {
  const {client, sent} = openrouter(orAnswer);
  const system = [{type: 'text', text: 'Rules.', cache_control: {type: 'ephemeral'}}];
  const answer = await client.messages.create({...ask([PDF, {type: 'text', text: 'Read.'}]), system, ...json});
  assert.equal(sent[0].model, 'anthropic/claude-haiku-5.5');
  assert.deepEqual(sent[0].system, system);
  assert.deepEqual(sent[0].messages[0].content[0], PDF);
  assert.deepEqual(sent[0].provider, {data_collection: 'deny', require_parameters: true});
  assert.deepEqual(sent[0].plugins, [{id: 'file-parser', pdf: {engine: 'native'}}], 'never the paid PDF reader');
  assert.doesNotMatch(JSON.stringify(sent[0].output_config), /maxItems/);
  assert.deepEqual([answer.usage.billing, answer.usage.provider, answer.engine], ['api', 'openrouter', 'openrouter']);
  const price = priceOf(answer.usage, {input: 99, output: 99});
  assert.ok(Math.abs((10 * price.input + 5 * price.output) / 1e6 - 0.0123) < 1e-9, 'the caller\'s own sum gives what OpenRouter billed');
});

test('OpenRouter: the person\'s own model replaces every tier; one that cannot read files gets pages and text', async () => {
  const own = openrouter(orAnswer, {model: 'deepseek/some-model', readsFiles: false, pdfReader: async list => list.map(() => ({pages: ['cGFnZQ=='], text: 'Nine years'}))});
  await own.client.messages.create(ask([PDF, {type: 'text', text: 'Read.'}]));
  await own.client.messages.create({...ask(), model: 'claude-opus-5-5'});
  assert.deepEqual(own.sent.map(one => one.model), ['deepseek/some-model', 'deepseek/some-model']);
  assert.deepEqual(own.sent[0].messages[0].content.map(block => block.type), ['text', 'image', 'text']);
  assert.match(own.sent[0].messages[0].content[0].text, /Nine years/);
  assert.equal(own.sent[0].plugins, undefined);
  const picked = ai.client(store({aiEngine: 'openrouter', openrouterModel: {id: 'x/y', files: false}}, {OPENROUTER_API_KEY: 'k'}));
  assert.deepEqual([picked.model, picked.readsFiles], ['x/y', false]);
});

test('OpenRouter: no credit, a refused key, busy; its SDK carries only OpenRouter\'s key, to OpenRouter', async () => {
  const fails = (status, check, extra = {}) => assert.rejects(openrouter(Object.assign(new Error('x'), {status, ...extra})).client.messages.create(ask()), check);
  await fails(402, error => error instanceof AiLimit && /credit/.test(error.message));
  await fails(401, error => error instanceof AiLimit && error.final && /key/.test(error.message));
  await fails(403, error => error instanceof AiError && !(error instanceof AiLimit));
  await fails(429, AiUnavailable);
  await fails(529, AiUnavailable);
  const bug = new TypeError('x is undefined');
  await assert.rejects(openrouter(bug).client.messages.create(ask()), error => error === bug);
  await assert.rejects(new OpenRouterApi({env: {}}).messages.create(ask()), error => error instanceof AiLimit && /OpenRouter API key/.test(error.message));
  const before = {...process.env};
  Object.assign(process.env, {ANTHROPIC_API_KEY: 'sk-ant-mine', ANTHROPIC_BASE_URL: 'https://relay.invalid'});
  try {
    let request = null;
    await new OpenRouterApi({apiKey: 'or-key', env: {}, fetch: async (url, options) => { request = {url: String(url), headers: new Headers(options.headers)}; return Response.json(orAnswer); }}).messages.create(ask());
    assert.equal(request.url, 'https://openrouter.ai/api/v1/messages');
    assert.equal(request.headers.get('authorization'), 'Bearer or-key');
    assert.equal(request.headers.get('x-api-key'), null, 'the Anthropic key never leaves for OpenRouter');
  } finally { for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']) { if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; } }
});

test('OpenRouter\'s model list keeps the models that answer in a JSON schema, and says which read files', async () => {
  const data = [{id: 'a/one', name: 'One', supported_parameters: ['structured_outputs'], architecture: {input_modalities: ['text', 'file']}}, {id: 'b/two', name: 'Two', supported_parameters: ['tools']},
    {id: 'a/one:batch', name: 'One batch', supported_parameters: ['structured_outputs']}, {id: 'c/three', name: 'Three', supported_parameters: ['structured_outputs'], architecture: {input_modalities: ['text']}}];
  assert.deepEqual(await listModels({fetch: async () => Response.json({data})}), [{id: 'a/one', name: 'One', files: true}, {id: 'c/three', name: 'Three', files: false}]);
});

// ---------- Antigravity ----------
const MODELS = 'gemini-4-hydrogen-low     Gemini 4 Hydrogen (Low)\ngemini-4-hydrogen-medium  Gemini 4 Hydrogen (Medium)\n';
const result = (extra = {}) => ({event: 'result', result: {status: 'SUCCESS', response: 'ok', usage: {input_tokens: 100, cache_read_tokens: 30, output_tokens: 5, thinking_tokens: 2}, ...extra}});
function agy(events, {code = 0, stderr = '', models = MODELS, binary = `/fake/agy-${Math.random()}`, ...options} = {}) {
  const calls = [];
  const spawnFn = (file, args, {cwd, env}) => {
    const child = Object.assign(new EventEmitter(), {stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => {}});
    child.stdin = {on: () => {}, end: prompt => setImmediate(() => {
      const folder = args[args.indexOf('--add-dir') + 1] && args.includes('--add-dir') ? args[args.indexOf('--add-dir') + 1] : cwd;
      const agent = path.join(folder, '.agents', 'agents', 'jobadabra', 'agent.md');
      calls.push({args, prompt, env, folder, agent: fs.existsSync(agent) ? fs.readFileSync(agent, 'utf8') : '', schema: args.includes('--json-schema') ? JSON.parse(fs.readFileSync(args[args.indexOf('--json-schema') + 1], 'utf8')) : null});
      const list = typeof events === 'function' ? events(calls.length) : events;
      child.stdout.emit('data', list.map(event => `${JSON.stringify(event)}\n`).join('')); child.stderr.emit('data', stderr); child.emit('close', code);
    })};
    return child;
  };
  return {calls, client: new Antigravity({binary, spawnFn, run: (file, args, opts, done) => done(null, models), env: {PATH: '/bin', GEMINI_API_KEY: 'g'}, log: () => {}, ...options})};
}

test('Antigravity: the prompt on stdin and the rules in a file, never on the command line; no tools, sandbox, schema file; the folder is removed', async () => {
  const {client, calls} = agy([{event: 'init', init: {tools: []}}, result({structured_output: {summary: 'done'}})]);
  const answer = await client.messages.create({...ask('My CV says /help'), system: 'Secret rules.', ...json});
  assert.deepEqual(JSON.parse(answer.content[0].text), {summary: 'done'});
  const [call] = calls;
  assert.doesNotMatch(call.args.join(' '), /My CV|Secret rules|dangerously/);
  const sent = JSON.parse(call.prompt);
  assert.equal(sent.event, 'user');
  assert.ok(sent.message.content.startsWith('My CV says /help'));
  assert.ok(call.prompt.endsWith('\n') && call.prompt.trim().split('\n').length === 1, 'one JSON line');
  assert.match(call.agent, /^---\nname: jobadabra\n[\s\S]*tools: \[\]\n[\s\S]*---\nSecret rules\.$/);
  for (const flag of ['--sandbox', '--disable-slash-commands']) assert.ok(call.args.includes(flag), flag);
  assert.equal(call.args[call.args.indexOf('--agent') + 1], 'jobadabra');
  assert.equal(call.args[call.args.indexOf('--model') + 1], 'gemini-4-hydrogen-low');
  assert.deepEqual(call.schema.required, ['summary']);
  assert.ok(!fs.existsSync(call.folder));
  assert.deepEqual([answer.usage.input_tokens, answer.usage.cache_read_input_tokens, answer.usage.output_tokens, answer.usage.billing], [70, 30, 7, 'subscription']);
});

// Why (15 Dec 2026, JOBADABRA-APP-63/-66, an adopter on Windows): agy keeps its own task list (manage_task) whatever the agent file says (antigravity-cli#1015).
test('Antigravity: its own task list is allowed by its exact name; any other tool still throws the answer away', async () => {
  const plan = {event: 'step_update', step_update: {step_type: 'tool', tool_name: 'manage_task', tool_info: {name: 'manage_task', parameters: {action: 'create'}}}};
  assert.equal((await agy([plan, result()]).client.messages.create(ask())).content[0].text.length > 0, true);
  const view = {event: 'step_update', step_update: {step_type: 'tool', tool_name: 'view_file', tool_info: {name: 'view_file', output: 'private words'}}};
  for (const stream of [[plan, view, result()], [view, plan, result()]]) {
    await assert.rejects(agy(stream).client.messages.create(ask()), error => error instanceof AiError && /used a tool \(view_file\)/.test(error.message));
  }
});

// Why (16 Dec 2026, two adopters on 0.9.62, JOBADABRA-APP-6E/-5K, and the fill's APP-6F): agy streams the model's messages as agent_response steps and result.response is
// only the last; the JSON came before a task-list step and a closing sentence. The twin of the engine's test, shape by shape.
test('Antigravity: the JSON answer is found wherever agy put it; only one that matches the schema is kept', async () => {
  const step = (index, text) => ({event: 'step_update', step_update: {step_index: index, state: 'ACTIVE', step_type: 'agent_response', text_delta: text}});
  const task = {event: 'step_update', step_update: {step_index: 3, state: 'DONE', step_type: 'tool', tool_name: 'manage_task'}};
  const shapes = {
    'json, then its task list, then a closing sentence': [step(2, '{"summary": '), step(2, '"yes"}'), task, step(4, 'Done.'), result({response: 'Done.'})],
    'json, then an empty result': [step(2, '{"summary": "yes"}'), task, result({response: ''})],
    'structured_output as a JSON string': [result({response: '', structured_output: '{"summary": "yes"}'})],
    'json in a fence': [result({response: 'Here:\n```json\n{"summary": "yes"}\n```'})],
    'an older answer, then the newest': [step(2, '{"summary": "old"}'), result({response: '{"summary": "yes"}'})],
    'a newest answer missing a field, an older one complete': [step(2, '{"summary": "yes"}'), result({response: '{"list": []}'})],
  };
  for (const [shape, events] of Object.entries(shapes)) {
    const answer = await agy(events).client.messages.create(ask('x', json));
    assert.deepEqual(JSON.parse(answer.content[0].text), {summary: 'yes'}, shape);
  }
});

// Why (owner, 14 Dec 2026, the first real run, "fix this problem"): 0 of 60 jobs scored. An empty `tools` list is agy's default and takes nothing away; excludeDefaultComponents is the documented way.
test('Antigravity: its own tools and prompt are left out, and an answer it still reached with a tool is thrown away, the tool named and nothing it read', async () => {
  const {client, calls} = agy([{event: 'step_update', step_update: {step_type: 'tool', tool_name: 'view_file', tool_info: {name: 'view_file', output: 'private words'}}}, result()]);
  await assert.rejects(client.messages.create(ask()), error => error instanceof AiError && /used a tool \(view_file\)/.test(error.message) && !/private/.test(error.message));
  const head = calls[0].agent.split('---')[1];
  assert.match(head, /\nexcludeDefaultComponents: true\n/);
  assert.match(head, /\ntools: \[\]\n/);
});

test('Antigravity: the schema is in the question and in the second ask, so a missing required field can be given', async () => {
  const schema = {type: 'object', required: ['score', 'confidence'], properties: {score: {type: 'integer'}, confidence: {type: 'string'}}};
  const {client, calls} = agy(n => [result({structured_output: n === 1 ? {score: 70} : {score: 70, confidence: 'high'}})]);
  const answer = await client.messages.create(ask('x', {output_config: {format: {type: 'json_schema', schema}}}));
  assert.deepEqual(JSON.parse(answer.content[0].text), {score: 70, confidence: 'high'});
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.ok(JSON.parse(call.prompt).message.content.includes('"required":["score","confidence"]'));
    assert.ok(call.args.includes('--json-schema'), 'its own check stays on');
  }
});

// Claude Code and Codex are given the schema as a flag: the first ask leaves it there, the second, after an answer that missed it, says it.
test('every command-line engine: the second ask carries the schema', async () => {
  const prompts = [];
  class Native extends CliAdapter {
    static tool = 'Native'; static queue = run => run();
    async build() { return {args: [], prompt: 'Q', native: true}; }
    async runCall(args, prompt) { prompts.push(prompt); return {}; }
    parse() { return {data: {}, stop: 'end_turn'}; }
    answer() { return prompts.length === 1 ? '{}' : '{"summary":"ok"}'; }
    usage() { return usageOf({}); }
  }
  await new Native({binary: '/x', log: () => {}}).messages.create(ask('x', json));
  assert.equal(prompts[0], 'Q');
  assert.ok(prompts[1].includes('"summary"') && /must match this JSON schema/.test(prompts[1]));
});

test('Antigravity: a PDF goes as its text; a scanned one, a picture and a web search are refused before it runs, saying why', async () => {
  const read = text => ({pdfReader: async list => list.map(() => ({pages: ['cGFnZQ=='], text}))});
  const pdf = agy([result()], read('Nine years at Acme'));
  await pdf.client.messages.create(ask([PDF, {type: 'text', text: 'Read.'}]));
  assert.match(JSON.parse(pdf.calls[0].prompt).message.content, /Nine years at Acme[\s\S]*Read\./);
  for (const [content, extra, options] of [[[PDF], {}, read('  ')], [[PNG], {}, {}], ['x', {tools: [{type: 'web_search_20250305'}]}, {}]]) {
    const one = agy([result()], options);
    await assert.rejects(one.client.messages.create(ask(content, extra)), error => error instanceof AiError && /Antigravity cannot/.test(error.message));
    assert.equal(one.calls.length, 0);
  }
});

test('Antigravity: signed out, plan limit, other failures, not installed; one repair of a wrong answer', async () => {
  const fails = (extra, options, check) => assert.rejects(agy([{event: 'result', result: {status: 'ERROR', response: '', ...extra}}], {code: 1, ...options}).client.messages.create(ask()), check);
  await fails({error: 'authentication required'}, {}, error => error.kind === 'signed-out' && error instanceof AiLimit && error.final);
  await fails({error: 'RESOURCE_EXHAUSTED: quota reached'}, {}, error => error.kind === 'limit' && error instanceof AiLimit && !error.final);
  await fails({error: 'boom'}, {}, error => error.kind === 'failed');
  await assert.rejects(agy([], {code: 1, stderr: 'authentication required'}).client.messages.create(ask()), error => error.kind === 'signed-out');
  await assert.rejects(new Antigravity({binary: ''}).messages.create(ask()), error => error.kind === 'missing' && error instanceof AiLimit);
  const repair = agy(n => [result({response: n === 1 ? 'no' : '{"summary":"fixed"}'})]);
  assert.deepEqual(JSON.parse((await repair.client.messages.create(ask('x', json))).content[0].text), {summary: 'fixed'});
  assert.equal(repair.calls.length, 2);
});

test('Antigravity: a model only when this install lists it, else its own default; found where Google\'s installer puts it', () => {
  const listed = new Set(['gemini-4-hydrogen-low', 'gemini-4-carbon-high']);
  assert.equal(pickModel('claude-opus-5-5', listed), 'gemini-4-carbon-high');
  assert.equal(pickModel('claude-haiku-5-5', listed), 'gemini-4-hydrogen-low');
  assert.equal(pickModel('claude-sonnet-5-5', new Set(['other'])), '');
  assert.equal(antigravityBinary({HOME: '/h', PATH: '/bin'}, file => file === '/h/.local/bin/agy', 'darwin', ''), '/h/.local/bin/agy');
  assert.equal(antigravityBinary({USERPROFILE: 'C:\\u', LOCALAPPDATA: 'C:\\l', PATH: ''}, file => file === 'C:\\l\\agy\\bin\\agy.exe', 'win32', ''), 'C:\\l\\agy\\bin\\agy.exe');
});

// ---------- families, money, keys ----------
test('a new family never runs on another family\'s key: the client, Always on, the fallback and the Claude-only features', () => {
  const claudeKey = {ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o'};
  const want = {gemini: ['google', 'gemini'], antigravity: ['google', 'gemini'], openrouter: ['openrouter', 'openrouter']};
  for (const [engine, [family, alwaysOn]] of Object.entries(want)) {
    const settings = {aiEngine: engine, aiFallback: true};
    assert.equal(ai.family(settings, claudeKey), family);
    assert.equal(ai.alwaysOnEngine(settings, claudeKey), alwaysOn, engine);
    const client = ai.client(store(settings, claudeKey));
    assert.deepEqual([client.engine, client.fallback], [engine, null], 'no key of its own family: no fallback');
    assert.equal(claudeCode.client(store(settings, claudeKey)).engine, engine, 'the older callers get it too, never their Claude key');
    assert.equal(windowNames.claudeFeatures(engine), false);
    assert.ok(NAMES[engine]);
  }
  for (const [engine, spec] of Object.entries(ai.ENGINES)) {
    assert.equal(windowNames.familyOf(engine), spec.family, `renderer/ai-name.js ${engine}`);
    assert.equal(familyOfEngine(engine), spec.family, `lib/ai/names.js ${engine}`);
  }
  assert.equal(ai.client(store({aiEngine: 'antigravity', aiFallback: true}, {GEMINI_API_KEY: 'g'})).fallback().engine, 'gemini');
  assert.equal(ai.ready({aiEngine: 'gemini'}, claudeKey), false);
  assert.equal(ai.ready({aiEngine: 'openrouter'}, {OPENROUTER_API_KEY: 'k'}), true);
});

test('the engine run gets the choice, its binary and model, and the family\'s fallback only on the tick', () => {
  const run = (settings, keys = {}) => claudeCode.pipelineVariables(settings, !!keys.ANTHROPIC_API_KEY, !!keys.OPENAI_API_KEY, keys);
  assert.deepEqual(run({aiEngine: 'gemini'}), {JOBADABRA_AI_ENGINE: 'gemini'});
  assert.deepEqual(run({aiEngine: 'openrouter', openrouterModel: {id: 'x/y', files: true}}), {JOBADABRA_AI_ENGINE: 'openrouter', JOBADABRA_OPENROUTER_MODEL: 'x/y'});
  assert.deepEqual(run({aiEngine: 'antigravity', antigravity: {path: '/a/agy'}, aiFallback: true}, {GEMINI_API_KEY: 'g'}), {JOBADABRA_AI_ENGINE: 'antigravity', JOBADABRA_AGY_BIN: '/a/agy', JOBADABRA_AI_FALLBACK: 'gemini'});
  assert.deepEqual(run({aiEngine: 'antigravity', antigravity: {path: '/a/agy'}}, {GEMINI_API_KEY: 'g'}), {JOBADABRA_AI_ENGINE: 'antigravity', JOBADABRA_AGY_BIN: '/a/agy'});
});

test('no CLI the app starts is handed any AI key the app holds', () => {
  const all = {PATH: '/bin', ...Object.fromEntries(Object.values(ai.ENGINES).filter(one => one.key).map(one => [one.key, 'k'])), GOOGLE_API_KEY: 'k'};
  for (const env of [agyEnv(all), codexEnv(all), cleanEnv(all)]) assert.deepEqual(Object.keys(env).filter(name => /API_KEY/.test(name)), []);
});

test('tiers: every family has its three models, and the person\'s OpenRouter model wins over all of them', () => {
  assert.deepEqual(familyModel('claude-haiku-5-5', null, 'google', {}), {model: 'gemini-3.5-flash-lite', effort: null});
  assert.deepEqual(familyModel('claude-sonnet-5-5', null, 'google', {}), {model: 'gemini-4-hydrogen', effort: 'medium'});
  assert.deepEqual(familyModel('claude-opus-5-5', 'low', 'google', {}), {model: 'gemini-4-carbon', effort: 'low'});
  assert.equal(familyModel('claude-sonnet-5-5', null, 'openrouter', {}).model, 'anthropic/claude-sonnet-5.5');
  assert.equal(familyModel('claude-sonnet-5-5', null, 'openrouter', {JOBADABRA_OPENROUTER_MODEL: 'x/y'}).model, 'x/y');
});
