// A Claude Code or Codex plan that stops answering "signed in" is noticed from a real task, not only from Verify (owner, 12 Dec 2026: "Can we detect also a subscription
// that is not active anymore ?", then "Next PR (Recommended)"). lib/plan-health.js keeps it in the plan's own record (settings.claudeCode / settings.codex), so
// Settings and the AI question read it as they read Verify's answer. A usage limit is not kept: it resets by itself and a kept one would block presses after it did.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {Codex, SHELL} from '../../../lib/ai/codex-cli.js';
import {facts, readiness} from '../../../lib/plan-readiness.js';
import {watchPlanHealth} from '../../../lib/plan-health.js';
import {cliStates, planTrouble} from '../../../lib/ai-needed.js';

// A spawned Codex that answers stdout with exit code; nothing real runs.
const fakeSpawn = answer => (binary, args, {cwd}) => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
  child.stdin = {on: () => {}, end: () => setImmediate(() => { const {stdout, code} = answer(); child.stdout.emit('data', stdout); child.emit('close', code); })};
  return child;
};
const features = (binary, args, options, callback) => callback(null, `${SHELL}  stable  true\n`);
const ok = [{type: 'thread.started'}, {type: 'turn.started'}, {type: 'item.completed', item: {type: 'agent_message', text: 'done'}},
  {type: 'turn.completed', usage: {input_tokens: 1, output_tokens: 1}}].map(event => JSON.stringify(event)).join('\n');
const signedOut = JSON.stringify({type: 'error', message: 'Not logged in. Run codex login'});
const limit = JSON.stringify({type: 'turn.failed', error: {message: 'You\'ve hit your usage limit'}});
const ask = stdout => new Codex({binary: '/fake/codex', run: features, env: {}, spawnFn: fakeSpawn(() => ({stdout, code: stdout === ok ? 0 : 1}))})
  .messages.create({model: 'm', max_tokens: 5, messages: [{role: 'user', content: 'hi'}]});
const storage = () => {
  let settings = {codexFile: '/fake/codex', codex: {installed: true, path: '/fake/codex', authenticated: true, login: 'signed-in', failure: '', error: '', checkedAt: '2026-12-12T08:00:00.000Z'}};
  return {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }};
};
const state = store => readiness(facts('openai', {settings: store.settings(), exists: file => file === '/fake/codex', env: {}, platform: 'darwin', list: () => []}));

test('a real Codex task that says "not logged in" marks the plan signed out (once); a later good answer clears it', async () => {
  const store = storage(), told = [];
  const stop = watchPlanHealth(() => store, {onSignedOut: family => told.push(family), now: () => '2026-12-12T09:00:00.000Z'});
  assert.equal(state(store), 'ready');
  await assert.rejects(ask(signedOut));
  assert.equal(state(store), 'sign-in', 'Settings and the AI question now say the plan must be signed in again');
  assert.equal(store.settings().codex.checkedAt, '2026-12-12T09:00:00.000Z');
  await assert.rejects(ask(signedOut));
  assert.deepEqual(told, ['openai'], 'the window is told once, not on every failed step');
  await ask(ok);
  assert.equal(state(store), 'ready', 'a good answer from the plan clears it');
  stop();
});

test('a usage limit from a task is not kept (it resets by itself); a good answer leaves a Verify failure alone', async () => {
  const store = storage();
  const stop = watchPlanHealth(() => store);
  await assert.rejects(ask(limit));
  assert.equal(state(store), 'ready');
  store.saveSettings({codex: {...store.settings().codex, failure: 'needs-git', authenticated: true}});
  await ask(ok);
  assert.equal(store.settings().codex.failure, 'needs-git', 'only the sign-out a task heard is cleared by a task');
  stop();
});

test('Settings\' AI row gets the plan\'s reason once a task heard the sign-out (state().aiPlanTrouble)', async () => {
  const store = storage(), real = cliStates.of;
  cliStates.of = (family, settings) => readiness(facts(family, {settings, exists: file => file === '/fake/codex', env: {}, platform: 'darwin', list: () => []}));
  store.saveSettings({aiEngine: 'codex'});
  const stop = watchPlanHealth(() => store);
  try {
    assert.equal(planTrouble(store), '');
    await assert.rejects(ask(signedOut));
    assert.equal(planTrouble(store), 'Codex can\'t run: sign in, or your plan has run out');
  } finally { stop(); cliStates.of = real; }
});
