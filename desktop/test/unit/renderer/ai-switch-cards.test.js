// The AI chooser in Settings, played in the real renderer page (renderer/pages/ai-engine.js) on a tiny DOM with a fake window.pilot (owner, 8 Dec 2026; 11 Dec 2026): a card
// switches only once its AI is proven (a plan answers one test call, a key is saved and passes its test), with a "Switched to <name> · Undo" pop-up; leaving the AI settings while the AI cannot run asks "Switch back to <previous>" / "Add Claude API key" (and Try again when set up but not running).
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
const listeners = new Map();   // the window's own events: the key box's 'ai-key-saved' reaches the chooser
globalThis.addEventListener = (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); };
globalThis.removeEventListener = (name, fn) => listeners.get(name)?.delete(fn);
const fire = (name, detail) => { for (const fn of listeners.get(name) || []) fn({detail}); return detail; };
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

async function onBrokenKey(t) {   // the API key chosen with no key saved (an install from before this rule, or a key deleted): the guard's state
  const box = await onFree(t);
  shared.state = {settings: {aiFree: false, aiEngine: 'api'}, secrets: {}, ownSecrets: {}};
  box.replaceChildren(); mountEngine(box, {context: 'settings'}); await settle();
  calls.length = 0; toasts.length = 0;
  return box;
}

// Owner, 11 Dec 2026: "we switched to API key, but no api key added... This should not remain selected. Should inform the user this cannot be set".
test('17 Nov case: on Free AI, the API key card with no key saved switches nothing: its key box opens, Built-in AI stays, leaving asks nothing', async t => {
  const box = await onFree(t);
  card(box, 'family-claude').click(); await settle();
  assert.deepEqual(calls, [], 'the Claude card only opens its two cards');
  card(box, 'api').click(); await settle();
  assert.deepEqual(calls, [], 'no switch, no test: there is no key to test');
  assert.equal(inUse(), 'free');
  assert.deepEqual(toasts, [], 'no "Switched to" pop-up');
  // Owner, 11 Dec 2026: "the api key field/input should not be shown when subscription card is selected": the key box belongs to the card drawn selected.
  assert.equal(card(box, 'api').classList.contains('is-selected'), true, 'the card being tried is the one drawn selected, its key box under it');
  assert.equal(inUse(), 'free', 'nothing is saved until a key works');
  assert.match(box.textContent, /Add your key to use it\. Your AI stays Built-in AI until then\./);
  assert.equal(aiLeaveGuard(() => {}), true, 'Built-in AI still runs: leaving asks nothing');
});

test('the key saved and tested in its box switches to it, with "Switched to Claude (API key)" and Undo; Undo brings Built-in AI back', async t => {
  const box = await onFree(t);
  card(box, 'family-claude').click(); await settle();
  card(box, 'api').click(); await settle();
  shared.state = withOwnKey(shared.state, 'ANTHROPIC_API_KEY', {ANTHROPIC_API_KEY: true});   // pages/connections.js: the key passed its test and was saved
  const saved = fire('ai-key-saved', {name: 'ANTHROPIC_API_KEY', switching: false}); await settle();
  assert.equal(saved.switching, true, 'the key box leaves its own "works" pop-up out');
  assert.deepEqual(calls, [['setAiEngine', 'api']], 'switched once; the key was just tested');
  assert.equal(toasts.at(-1).title, 'Switched to Claude (API key)');
  assert.equal(card(box, 'api').classList.contains('is-selected'), true);
  toasts.at(-1).action.run(); await settle();   // Undo
  assert.deepEqual(calls.at(-1), ['useAiEngine', 'free']);
  assert.equal(toasts.at(-1).title, 'Switched back to Built-in AI');
});

test('a saved key is tested before the switch; a refused key keeps Built-in AI and says why', async t => {
  const box = await onFree(t);
  shared.state = withOwnKey(shared.state, 'ANTHROPIC_API_KEY', {ANTHROPIC_API_KEY: true});
  const pilot = globalThis.window.pilot, use = pilot.useAiEngine;
  t.after(() => { pilot.useAiEngine = use; });
  pilot.useAiEngine = async id => { calls.push(['useAiEngine', id]); return {ok: false, error: 'The Claude API key was refused.'}; };
  card(box, 'family-claude').click(); await settle();
  card(box, 'api').click(); await settle();
  assert.deepEqual(calls, [['useAiEngine', 'api']], 'one test of the key (lib/setup-handlers.js useAiEngine)');
  assert.equal(shared.state.settings.aiFree, true, 'Built-in AI stays');
  assert.deepEqual(toasts, []);
  assert.match(box.textContent, /The Claude API key was refused\./);
});

// Owner, 11 Dec 2026: "if he chooses claude/chatgpt subscription... we should test that their subscription work... Then only at that point we show a toast".
test('the plan card makes one test call first: a plan that cannot run keeps Built-in AI, says why in one card; once it works the person goes on to it', async t => {
  const box = await onFree(t);
  const pilot = globalThis.window.pilot, verify = pilot.verifyClaudeCode;
  t.after(() => { pilot.verifyClaudeCode = verify; });
  const signedOut = {...missing, state: 'sign-in', installed: true, path: '/usr/local/bin/claude', login: 'signed-out'};
  let answer = signedOut, checks = 0;
  pilot.verifyClaudeCode = async () => { checks++; return answer; };
  card(box, 'family-claude').click(); await settle();
  card(box, 'cli').click(); await settle();
  assert.equal(checks, 1, 'one test call through Claude Code');
  assert.deepEqual(calls, [], 'no switch');
  assert.equal(shared.state.settings.aiFree, true);
  assert.equal(box.querySelectorAll('.alert').length, 1, 'one card, no second message under it (owner, 14 Dec 2026)');
  assert.match(box.querySelector('.alert').textContent, /Your AI stays Built-in AI\./);
  answer = {...signedOut, state: 'ready', authenticated: true, login: 'signed-in', checkedAt: 2};   // the person signed in
  [...box.querySelectorAll('button')].find(button => button.dataset.action === 'check').click(); await settle();
  assert.equal(checks, 2);
  assert.deepEqual(calls, [['setAiEngine', 'cli']]);
  assert.equal(toasts.at(-1).title, 'Switched to Claude Code');
  assert.equal(card(box, 'cli').classList.contains('is-selected'), true);
});

test('the key box shows only under the API key card drawn selected: a plan card selected never shows it (owner, 11 Dec 2026)', async t => {
  const box = await onFree(t);
  const foot = document.createElement('div'); foot.dataset.family = 'claude'; document.getElementById('setting-ai').append(foot);
  card(box, 'family-claude').click(); await settle();
  card(box, 'api').click(); await settle();
  assert.equal(foot.hidden, false, 'the API key card: its key box shows');
  assert.equal(card(box, 'api').classList.contains('is-selected'), true);
  card(box, 'cli').click(); await settle();   // the plan card (here not installed: it cannot run)
  assert.equal(card(box, 'cli').classList.contains('is-selected'), true, 'the plan card is the one drawn selected');
  assert.equal(foot.hidden, true, 'with a plan card selected, no key box');
});

test('a plan whose program is not on this computer says so, not "sign in" (Gitar on #4591)', async t => {
  const box = await onFree(t);   // the fake pilot answers Claude Code as not installed
  card(box, 'family-claude').click(); await settle();
  card(box, 'cli').click(); await settle();
  assert.deepEqual(calls, [], 'no switch');
  assert.match(box.querySelector('.alert').textContent, /Claude Code is not on this computer yet\..*Your AI stays Built-in AI\./s);
  assert.doesNotMatch(box.textContent, /sign in, or your plan has run out/);
});

// Owner, 11 Dec 2026: "make sure when he leaves the page, he has a working configuration" · "suggest to fallback to Built-in AI".
test('an AI chosen that cannot run (the API key, no key): leaving asks "Stay and fix" or "Use Built-in AI"; Stay keeps the person, Built-in AI switches and lets them go', async t => {
  await onBrokenKey(t);
  let left = 0;
  assert.equal(aiLeaveGuard(() => { left++; }), false, 'no key: leaving is held');
  const dialog = document.querySelector('dialog.ai-guard');
  assert.match(dialog.textContent, /Your AI isn't working yet.*The Claude API key is missing\./);
  assert.deepEqual([...dialog.querySelectorAll('button')].map(button => button.textContent), ['Stay and fix', 'Use Built-in AI']);
  guardButton('Stay and fix').click(); await settle();
  assert.equal(left, 0);
  assert.equal(inUse(), 'api');
  aiLeaveGuard(() => { left++; });
  guardButton('Use Built-in AI').click(); await settle();
  assert.deepEqual(calls.at(-1), ['useAiEngine', 'free']);
  assert.equal(left, 1, 'then the move goes on');
});

test('the guard is only about the AI settings: with that panel hidden, leaving asks nothing', async t => {
  await onBrokenKey(t);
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
  guardButton('Use Built-in AI').click(); await settle();
  assert.deepEqual(calls, [['useAiEngine', 'free']]);
  assert.equal(left, 1);
  assert.equal(aiStepGuard(() => {}), true, 'Built-in AI works: the step lets the person go');
});

test('a refused switch keeps the AI in use selected and says why (Gitar on #4556)', async t => {
  const box = await onBrokenKey(t);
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

test('Claude Code that cannot run: leaving asks Stay and fix or Use Built-in AI; Stay keeps the person on the page, where the card\'s own Try again lives', async t => {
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
  pilot.claudeCodeStatus = async () => limit;
  pilot.verifyClaudeCode = async () => limit;
  mountEngine(box, {context: 'settings'});
  await settle();
  card(box, 'cli').click(); await settle();   // the AI in use: its check runs and says the plan has run out
  let left = 0;
  assert.equal(aiLeaveGuard(() => { left++; }), false);
  const dialog = document.querySelector('dialog.ai-guard');
  assert.match(dialog.textContent, /Claude Code can't run: sign in, or your plan has run out\./);
  assert.deepEqual([...dialog.querySelectorAll('button')].map(button => button.textContent), ['Stay and fix', 'Use Built-in AI']);
  guardButton('Stay and fix').click(); await settle();
  assert.equal(left, 0, 'the person stays to fix it');
  assert.deepEqual(calls, [], 'nothing was switched');
});

// Why (14 Dec 2026, a person on 0.9.55): "switched to Claude, pressed Find jobs and it still goes to Antigravity". Claude was drawn selected, nothing was saved, and no word said so.
async function onAntigravity(t, claude = {}) {
  const box = await onFree(t), pilot = globalThis.window.pilot, kept = {status: pilot.claudeCodeStatus, verify: pilot.verifyClaudeCode};
  pilot.antigravityStatus = async () => ({...missing, family: 'google', state: 'ready', installed: true, authenticated: true, login: 'signed-in', path: '/fake/agy'});
  t.after(() => { delete pilot.antigravityStatus; pilot.claudeCodeStatus = kept.status; pilot.verifyClaudeCode = kept.verify; });
  pilot.claudeCodeStatus = pilot.verifyClaudeCode = async () => ({...missing, ...claude});
  shared.state = {settings: {aiEngine: 'antigravity'}, secrets: {}, ownSecrets: {}};
  box.replaceChildren(); mountEngine(box, {context: 'settings'}); await settle();
  calls.length = 0; toasts.length = 0;
  return box;
}
const mark = (box, id) => card(box, id)?.querySelector('.ui-pill')?.textContent || '';

test('the AI in use is marked "In use", also while another company is open; the card tried is marked "Not in use yet" and the words say who stays', async t => {
  const box = await onAntigravity(t);
  assert.deepEqual([mark(box, 'family-google'), mark(box, 'antigravity'), mark(box, 'family-claude')], ['In use', 'In use', '']);
  card(box, 'family-claude').click(); await settle();
  assert.deepEqual(calls, [], 'Claude Code is not on this computer: nothing to switch to');
  assert.deepEqual([mark(box, 'family-google'), mark(box, 'family-claude')], ['In use', 'Not in use yet']);
  assert.match(box.textContent, /Your AI stays Antigravity\./);
  card(box, 'cli').click(); await settle();
  assert.deepEqual([mark(box, 'cli'), mark(box, 'api'), mark(box, 'family-google')], ['Not in use yet', '', 'In use']);
  assert.deepEqual(calls, []);
});

test('leaving the AI settings with a card that is not in use yet says which AI runs, once, and lets the person go', async t => {
  const box = await onAntigravity(t);
  assert.equal(aiLeaveGuard(() => {}), true);
  assert.deepEqual(toasts, [], 'nothing was tried: nothing to say');
  card(box, 'family-claude').click(); await settle();
  assert.equal(aiLeaveGuard(() => {}), true);
  assert.deepEqual([toasts.length, toasts[0].title, toasts[0].body], [1, 'Your AI is still Antigravity', 'Claude is not in use yet.']);
  aiLeaveGuard(() => {});
  assert.equal(toasts.length, 1, 'said once');
  card(box, 'cli').click(); await settle();
  aiLeaveGuard(() => {});
  assert.equal(toasts.at(-1).body, 'Claude Code is not in use yet.');
});

test('a company whose plan program already works switches on its own click (owner, 14 Dec 2026: "Yes, switch directly"); the AI in use is never switched away by opening its own company', async t => {
  const box = await onAntigravity(t, {state: 'ready', installed: true, authenticated: true, login: 'signed-in', path: '/fake/claude'});
  card(box, 'family-claude').click(); await settle();
  assert.deepEqual(calls, [['setAiEngine', 'cli']]);
  assert.equal(toasts.at(-1).title, 'Switched to Claude Code');
  assert.deepEqual([mark(box, 'family-claude'), mark(box, 'cli'), mark(box, 'family-google')], ['In use', 'In use', '']);
  calls.length = 0;
  shared.state = {settings: {aiEngine: 'api'}, secrets: {ANTHROPIC_API_KEY: true}, ownSecrets: {ANTHROPIC_API_KEY: true}};
  box.replaceChildren(); mountEngine(box, {context: 'settings'}); await settle();
  card(box, 'family-openai').click(); await settle();
  card(box, 'family-claude').click(); await settle();
  assert.deepEqual(calls, [], 'the Claude API key in use stays, though Claude Code works too');
  assert.equal(mark(box, 'api'), 'In use');
});
