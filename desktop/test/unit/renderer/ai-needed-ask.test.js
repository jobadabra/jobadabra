// The AI switch's question where an AI task starts (owner, 8 Dec 2026, point 5), in the real renderer listener (renderer/pages/ai-needed-ask.js) on a tiny DOM:
// Apply held by the bridge (preload.cjs, pilot-needs-ai) asks "Your AI isn't working yet: <reason>" with one button, Fix in Settings, which opens Settings → Connections → AI
// and lets the press go (owner, 11 Dec 2026: "just redirect the user to Settings and let him test there the connections").
// Why: on 17 Nov → 8 Dec, Apply only said "Choose your AI in Settings → Connections → AI first", with no reason and no way back to Built-in AI.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const listeners = new Map(), fired = [], calls = [], opened = [];
Object.assign(globalThis.window, {
  addEventListener: (name, fn) => listeners.set(name, [...(listeners.get(name) || []), fn]),
  removeEventListener: (name, fn) => listeners.set(name, (listeners.get(name) || []).filter(item => item !== fn)),
  dispatchEvent: event => { fired.push(event.type); for (const fn of listeners.get(event.type) || []) fn(event); return true; },
});
let aiStopped = () => {};
globalThis.window.pilot = new Proxy({platform: 'darwin', state: async () => null, onAiStopped: fn => { aiStopped = fn; },
  verifyClaudeCode: async () => { calls.push('verify'); return {}; },
  useAiEngine: async id => { calls.push(id); return {ok: true, settings: {aiEngine: 'api', aiFree: true}}; }},
{get: (target, key) => target[key] ?? (async () => ({}))});
const document = globalThis.document;
document.addEventListener ??= () => {};
const {listenForAiNeed, listenForAiStops} = await import('../../../renderer/pages/ai-needed-ask.js');
listenForAiNeed({openAi: () => opened.push('ai')});
listenForAiStops({openAi: () => opened.push('ai'), builtIn: () => 'Built-in AI', settings: () => ({aiEngine: 'gemini'})});

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
const held = detail => { fired.length = calls.length = opened.length = 0; globalThis.window.dispatchEvent(new CustomEvent('pilot-needs-ai', {detail})); };
const question = () => document.querySelector('dialog.ai-guard');
const button = label => [...question().querySelectorAll('button')].find(item => item.textContent === label);

test('17 Nov case from Apply: the held press says why, with one button, Fix in Settings: it opens Settings → Connections → AI and lets the press go', async () => {
  held({reason: 'the Claude API key is missing', fix: 'add', engine: 'api', retry: false, previous: 'free'});
  assert.match(question().textContent, /^Your AI isn't working yet/);
  assert.equal(question().querySelector('.dialog-lead').textContent, 'The Claude API key is missing.');
  assert.deepEqual([...question().querySelectorAll('button')].map(item => item.textContent), ['Fix in Settings']);
  button('Fix in Settings').click(); await settle();
  assert.deepEqual(opened, ['ai']);
  assert.ok(fired.includes('pilot-ai-stay') && !fired.includes('pilot-ai-back'), 'the press is let go, not run again');
  assert.deepEqual(calls, [], 'nothing switches from here');
});

test('every cause asks the same one button: a plan that cannot run, a refused key, no AI chosen', async () => {
  for (const detail of [{reason: "Claude Code can't run: sign in, or your plan has run out", fix: 'cli', engine: 'cli', retry: true, previous: 'free'},
    {reason: 'the Claude API key was refused', fix: 'change', engine: 'api', retry: true, previous: 'cli'}, {reason: 'no AI is chosen', fix: 'choose', engine: '', retry: false, previous: ''}]) {
    held(detail);
    assert.deepEqual([...question().querySelectorAll('button')].map(item => item.textContent), ['Fix in Settings'], detail.reason);
    button('Fix in Settings').click(); await settle();
    assert.deepEqual(opened, ['ai']);
  }
});

// Owner, 17 Dec 2026: "always, no matter where we are in the app/process ... pop up this problem"; "Build it". Any AI call that stopped for good (a search's scoring, the Gmail check, a kit)
// says it on whatever screen is open, once per stop; Try again tests the AI with one call.
test('a stopped AI anywhere: "The AI isn\'t working" with Try again, Use Built-in AI and Fix in Settings, once per stop', async () => {
  fired.length = calls.length = opened.length = 0;
  question()?.remove();
  aiStopped({engine: 'gemini', reason: 'your Gemini key reached its limit'});
  assert.match(question().textContent, /^The AI isn't working/);
  assert.deepEqual([...question().querySelectorAll('button')].map(item => item.textContent), ['Try again', 'Use Built-in AI', 'Fix in Settings']);
  const first = question();
  aiStopped({engine: 'gemini', reason: 'your Gemini key reached its limit'});
  assert.equal(question(), first, 'a second call with the same stop opens nothing new');
  button('Try again').click(); await settle();
  assert.deepEqual(calls, ['gemini'], 'one test of the AI in use');
});

// Owner, 17 Dec 2026: "I want to see the popup right away after I update": a stop the app kept before the window opened (any earlier run's) is said as it opens.
test('a stop kept before the window opened is said as it opens, for the AI in use only', () => {
  question()?.remove();
  listenForAiStops({openAi: () => {}, builtIn: () => 'Built-in AI', settings: () => ({aiEngine: 'openai', aiPaused: {engine: 'gemini', reason: 'limit', at: 'T'}})});
  assert.equal(question(), null, 'another AI is in use now: nothing to say');
  listenForAiStops({openAi: () => {}, builtIn: () => 'Built-in AI', settings: () => ({aiEngine: 'gemini', aiPaused: {engine: 'gemini', reason: 'limit', at: 'T'}})});
  assert.match(question().textContent, /^The AI isn't working/);
  assert.equal(question().querySelector('.dialog-lead').textContent, 'Your Gemini key reached its limit.');
});

test('the same stop said again after the pop-up was closed (credit topped up, then spent again)', () => {
  question()?.remove();
  aiStopped({engine: 'openai', reason: 'your OpenAI key has no credit left'});
  button('Fix in Settings').click();
  question()?.remove();
  aiStopped({engine: 'openai', reason: 'your OpenAI key has no credit left'});
  assert.match(question().textContent, /^The AI isn't working/);
});

