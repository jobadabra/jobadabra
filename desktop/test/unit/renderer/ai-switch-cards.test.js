// The AI chooser in Settings, played in the real renderer page (renderer/pages/ai-engine.js) on a tiny DOM with a fake window.pilot (owner, 8 Dec 2026): a card click switches
// with a "Switched to <name> · Undo" pop-up; leaving the AI settings while the AI cannot run asks "Switch back to <previous>" / "Add Claude API key" (and Try again when set up but not running).
// Why: on 17 Nov one click on the API key card while on Free AI switched the engine and deleted Free's token; on 8 Dec Apply said "Choose your AI first".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const body = install();
const calls = [], toasts = [];
let refuseNext = false;
const missing = {family: 'claude', state: 'nothing', installed: false, authenticated: false, path: '', version: null, checkedAt: 1, login: ''};
globalThis.window.pilot = new Proxy({platform: 'darwin',
  claudeCodeStatus: async () => missing, codexStatus: async () => ({...missing, family: 'openai'}), verifyClaudeCode: async () => missing,
  setAiEngine: async id => { calls.push(['setAiEngine', id]); return {aiEngine: id, aiFree: false}; },
  useAiEngine: async id => { calls.push(['useAiEngine', id]); if (refuseNext) { refuseNext = false; return {ok: false, error: 'Built-in AI could not start just now.'}; } return {ok: true, settings: id === 'free' ? {aiEngine: 'api', aiFree: true} : {aiEngine: id, aiFree: false}}; },
  state: async () => null},
{get: (target, key) => target[key] ?? (async () => ({}))});
const document = globalThis.document;
for (const target of [globalThis, document]) { target.addEventListener ??= () => {}; target.removeEventListener ??= () => {}; }
globalThis.window.dispatchEvent ??= () => true;
const {shared} = await import('../../../renderer/pages/shared.js');
const {aiLeaveGuard, aiStepGuard, bindEngineToast, mountEngine} = await import('../../../renderer/pages/ai-engine.js');
const {chosen, withOwnKey} = await import('../../../renderer/ai-engine-view.js');
bindEngineToast(toast => toasts.push(toast));

const tick = () => new Promise(resolve => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const card = (box, id) => box.querySelector(`[data-choice="${id}"]`);
const inUse = () => chosen(shared.state.settings, false);
const guardButton = label => [...document.querySelectorAll('dialog.ai-guard button')].find(button => button.textContent === label);

async function onFree(t) {
  calls.length = 0; toasts.length = 0;
  for (const old of document.querySelectorAll('dialog')) old.remove();
  shared.state = {settings: {aiFree: true, aiEngine: 'api'}, secrets: {ANTHROPIC_API_KEY: true}, ownSecrets: {ANTHROPIC_API_KEY: false}};
  const panel = document.createElement('div');
  panel.id = 'setting-ai';
  const box = document.createElement('div');
  panel.append(box);
  body.append(panel);
  t.after(() => panel.remove());   // a connected box keeps the chooser's recheck timer alive
  mountEngine(box, {context: 'settings'});
  await settle();
  return box;
}

test('17 Nov case: on Free AI, the API key card is clicked, the person leaves: the guard asks; Undo brings Built-in AI back at once', async t => {
  const box = await onFree(t);
  assert.equal(aiLeaveGuard(() => {}), true, 'Built-in AI works: leaving asks nothing');
  card(box, 'family-claude').click(); await settle();
  assert.deepEqual(calls, [], 'the Claude card only opens its two cards');
  card(box, 'api').click(); await settle();
  assert.deepEqual(calls, [['setAiEngine', 'api']], 'the API key card switched, once');
  assert.equal(inUse(), 'api');
  assert.equal(toasts.at(-1).title, 'Switched to Claude API key');
  assert.equal(toasts.at(-1).action.label, 'Undo');
  let left = 0;
  assert.equal(aiLeaveGuard(() => { left++; }), false, 'no key: leaving is held');
  const dialog = document.querySelector('dialog.ai-guard');
  assert.match(dialog.textContent, /Your AI isn't working yet.*The Claude API key is missing\./);
  assert.deepEqual([...dialog.querySelectorAll('button')].map(button => button.textContent), ['Switch back to Built-in AI', 'Add Claude API key'], 'the fix names its AI; no Try again with no key');
  toasts.at(-1).action.run(); await settle();   // Undo
  assert.deepEqual(calls.at(-1), ['useAiEngine', 'free']);
  assert.equal(inUse(), 'free');
  assert.equal(toasts.at(-1).title, 'Switched back to Built-in AI');
  assert.equal(aiLeaveGuard(() => {}), true, 'Built-in AI works again: leaving asks nothing');
  assert.equal(left, 0);
});

test('the guard\'s "Switch back to Built-in AI" switches back and lets the person go; "Add Claude API key" keeps them', async t => {
  const box = await onFree(t);
  card(box, 'family-claude').click(); await settle();
  card(box, 'api').click(); await settle();
  let left = 0;
  aiLeaveGuard(() => { left++; });
  guardButton('Add Claude API key').click(); await settle();
  assert.equal(left, 0);
  assert.equal(inUse(), 'api');
  aiLeaveGuard(() => { left++; });
  guardButton('Switch back to Built-in AI').click(); await settle();
  assert.deepEqual(calls.at(-1), ['useAiEngine', 'free']);
  assert.equal(inUse(), 'free');
  assert.equal(left, 1, 'then the move goes on');
});

test('the guard is only about the AI settings: with that panel hidden, leaving asks nothing', async t => {
  const box = await onFree(t);
  card(box, 'family-claude').click(); await settle();
  card(box, 'api').click(); await settle();
  document.getElementById('setting-ai').hidden = true;
  assert.equal(aiLeaveGuard(() => {}), true);
});

test('the wizard\'s AI step asks the same when the person leaves it with an AI that cannot run (the 17 Nov state: API key chosen, no key); Built-in AI is the way back', async t => {
  calls.length = 0;
  for (const old of document.querySelectorAll('dialog')) old.remove();
  shared.state = {settings: {aiFree: false, aiEngine: 'api'}, secrets: {}, ownSecrets: {}};
  const box = document.createElement('div');
  body.append(box);
  t.after(() => box.remove());
  mountEngine(box, {context: 'wizard'});
  await settle();
  let left = 0;
  assert.equal(aiStepGuard(() => { left++; }), false);
  assert.match(document.querySelector('dialog.ai-guard').textContent, /The Claude API key is missing/);
  guardButton('Switch back to Built-in AI').click(); await settle();
  assert.deepEqual(calls, [['useAiEngine', 'free']]);
  assert.equal(left, 1);
  assert.equal(aiStepGuard(() => {}), true, 'Built-in AI works: the step lets the person go');
});

test('a refused switch keeps the AI that runs selected and says why (Gitar on #4556)', async t => {
  const box = await onFree(t);
  card(box, 'family-claude').click(); await settle();
  card(box, 'api').click(); await settle();
  refuseNext = true;
  card(box, 'free').click(); await settle();
  assert.equal(inUse(), 'api');
  assert.equal(card(box, 'api').classList.contains('is-selected'), true, 'the AI in use stays selected');
  assert.equal(card(box, 'free').classList.contains('is-selected'), false, 'not the card that failed');
  assert.match(box.textContent, /Built-in AI could not start/);
});

test('a Settings refresh that comes while Claude Code is being checked is applied when the check ends, never dropped (Gitar on #4556)', async t => {
  calls.length = 0;
  shared.state = {settings: {aiEngine: 'cli'}, secrets: {}, ownSecrets: {}};
  const panel = document.createElement('div');
  body.append(panel);
  t.after(() => panel.remove());
  let release;
  const verify = globalThis.window.pilot.verifyClaudeCode;
  t.after(() => { globalThis.window.pilot.verifyClaudeCode = verify; });
  const chooser = mountEngine(panel, {context: 'settings'});
  await settle();
  globalThis.window.pilot.verifyClaudeCode = () => new Promise(resolve => { release = () => resolve(missing); });
  card(panel, 'cli').click(); await settle();   // the AI in use: no switch, its check runs and holds the chooser busy
  assert.equal(typeof release, 'function', 'the check is running');
  shared.state.settings = {aiEngine: 'api', aiFree: true};   // Settings loads a newer state meanwhile (Built-in AI)
  chooser.refresh();
  release(); await settle();
  assert.equal(card(panel, 'free').classList.contains('is-selected'), true, 'the refresh was applied after the check');
  assert.deepEqual(calls, [], 'and nothing was switched');
});

// Main red after #4569 (10 Dec 2026, wizard e2e "a valid API key is accepted and saved: expected the cv step, the app shows ai"): on Built-in AI the setup's key save
// updated state.secrets only; state.ownSecrets still said "no Claude key", so the AI step's guard held Continue on "the API key is missing".
test('the setup\'s key save counts as the person\'s own key: from Built-in AI, API key card, key saved, Continue goes on with no question', async t => {
  calls.length = 0;
  for (const old of document.querySelectorAll('dialog')) old.remove();
  shared.state = {settings: {aiFree: true, aiEngine: 'api'}, secrets: {ANTHROPIC_API_KEY: true}, ownSecrets: {ANTHROPIC_API_KEY: false}};
  const box = document.createElement('div');
  body.append(box);
  t.after(() => box.remove());
  mountEngine(box, {context: 'wizard'});
  await settle();
  shared.state.settings = {aiFree: false, aiEngine: 'api'};   // the API key card (wizard: its own Save sets the engine)
  shared.state = withOwnKey(shared.state, 'ANTHROPIC_API_KEY', {ANTHROPIC_API_KEY: true});   // pages/wizard.js after saveSecret
  assert.equal(aiStepGuard(() => {}), true, 'Continue to the CV step');
  assert.equal(document.querySelector('dialog.ai-guard'), null, 'no question');
});

test('Claude Code that cannot run: Switch back, "Open Claude Code settings" and Try again; Try again checks the plan once more and lets the person go when it works (owner, 10 Dec 2026)', async t => {
  calls.length = 0;
  for (const old of document.querySelectorAll('dialog')) old.remove();
  shared.state = {settings: {aiEngine: 'cli'}, secrets: {}, ownSecrets: {}};
  const panel = document.createElement('div');
  panel.id = 'setting-ai';
  const box = document.createElement('div');
  panel.append(box); body.append(panel);
  t.after(() => panel.remove());
  const pilot = globalThis.window.pilot, verify = pilot.verifyClaudeCode, status = pilot.claudeCodeStatus;
  t.after(() => { pilot.verifyClaudeCode = verify; pilot.claudeCodeStatus = status; });
  const limit = {...missing, state: 'limit', installed: true, authenticated: false, path: '/usr/local/bin/claude'};
  let answer = limit, checks = 0;
  pilot.claudeCodeStatus = async () => answer;
  pilot.verifyClaudeCode = async () => { checks++; return answer; };
  mountEngine(box, {context: 'settings'});
  await settle();
  card(box, 'cli').click(); await settle();   // the AI in use: its check runs and says the plan has run out
  let left = 0;
  assert.equal(aiLeaveGuard(() => { left++; }), false);
  const dialog = document.querySelector('dialog.ai-guard');
  assert.match(dialog.textContent, /Claude Code can't run: sign in, or your plan has run out\./);
  assert.deepEqual([...dialog.querySelectorAll('button')].map(button => button.textContent), ['Switch back to Built-in AI', 'Open Claude Code settings', 'Try again']);
  answer = {...limit, state: 'ready', authenticated: true, checkedAt: 2};   // the person paid their plan
  const before = checks;
  guardButton('Try again').click(); await settle();
  assert.equal(checks, before + 1, 'Try again checked the plan once more');
  assert.equal(left, 1, 'it works now: the person goes on');
  assert.deepEqual(calls, [], 'nothing was switched');
});
