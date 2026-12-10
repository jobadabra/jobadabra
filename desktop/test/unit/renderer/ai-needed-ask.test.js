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
globalThis.window.pilot = new Proxy({platform: 'darwin', state: async () => null,
  verifyClaudeCode: async () => { calls.push('verify'); return {}; },
  useAiEngine: async id => { calls.push(id); return {ok: true, settings: {aiEngine: 'api', aiFree: true}}; }},
{get: (target, key) => target[key] ?? (async () => ({}))});
const document = globalThis.document;
document.addEventListener ??= () => {};
const {listenForAiNeed} = await import('../../../renderer/pages/ai-needed-ask.js');
listenForAiNeed({openAi: () => opened.push('ai')});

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
