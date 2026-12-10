// The AI switch's question where an AI task starts (owner, 8 Dec 2026, point 5), in the real renderer listener (renderer/pages/ai-needed-ask.js) on a tiny DOM:
// Apply held by the bridge (preload.cjs, pilot-needs-ai) asks "Your AI isn't working yet: <reason>"; Switch back switches and lets the press run again, Stay opens Settings → Connections → AI.
// Why: on 17 Nov → 8 Dec, Apply only said "Choose your AI in Settings → Connections → AI first", with no reason and no way back to Built-in AI.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const listeners = new Map(), fired = [], calls = [], toasts = [], opened = [];
Object.assign(globalThis.window, {
  addEventListener: (name, fn) => listeners.set(name, [...(listeners.get(name) || []), fn]),
  removeEventListener: (name, fn) => listeners.set(name, (listeners.get(name) || []).filter(item => item !== fn)),
  dispatchEvent: event => { fired.push(event.type); for (const fn of listeners.get(event.type) || []) fn(event); return true; },
});
let refuse = false;
globalThis.window.pilot = new Proxy({platform: 'darwin', state: async () => null,
  verifyClaudeCode: async () => { calls.push('verify'); return {}; },
  useAiEngine: async id => { calls.push(id); return refuse ? {ok: false, error: 'Built-in AI could not start just now.'} : {ok: true, settings: {aiEngine: 'api', aiFree: true}}; }},
{get: (target, key) => target[key] ?? (async () => ({}))});
const document = globalThis.document;
document.addEventListener ??= () => {};
const {listenForAiNeed} = await import('../../../renderer/pages/ai-needed-ask.js');
listenForAiNeed({toast: toast => toasts.push(toast), openAi: () => opened.push('ai')});

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
const held = detail => { fired.length = calls.length = toasts.length = opened.length = 0; globalThis.window.dispatchEvent(new CustomEvent('pilot-needs-ai', {detail})); };
const question = () => document.querySelector('dialog.ai-guard');
const button = label => [...question().querySelectorAll('button')].find(item => item.textContent === label);

test('17 Nov case from Apply: the held press asks the reason; Switch back to Built-in AI switches with no sign-in and the press runs again', async () => {
  held({reason: 'the Claude API key is missing', fix: 'add', engine: 'api', retry: false, previous: 'free'});
  assert.match(question().textContent, /^Your AI isn't working yet/);
  assert.equal(question().querySelector('.dialog-lead').textContent, 'The Claude API key is missing.');
  assert.deepEqual([...question().querySelectorAll('button')].map(item => item.textContent), ['Switch back to Built-in AI', 'Add Claude API key']);
  button('Switch back to Built-in AI').click(); await settle();
  assert.deepEqual(calls, ['free']);
  assert.ok(fired.includes('pilot-ai-back'), 'the held Apply runs again');
  assert.ok(!fired.includes('pilot-ai-stay'));
  assert.equal(toasts.at(-1).title, 'Switched back to Built-in AI');
  assert.deepEqual(opened, []);
});

test('the fix opens Settings → Connections → AI and lets the press go; with no AI chosen and none to go back to, "Choose your AI" is the only button', async () => {
  held({reason: 'no AI is chosen', fix: 'choose', engine: '', retry: false, previous: ''});
  assert.equal(question().querySelectorAll('button').length, 1);
  button('Choose your AI').click(); await settle();
  assert.deepEqual(opened, ['ai']);
  assert.ok(fired.includes('pilot-ai-stay') && !fired.includes('pilot-ai-back'));
  assert.deepEqual(calls, []);
});

test('a refused Switch back says why and goes to Settings → Connections → AI; the press is not run again', async () => {
  refuse = true;
  held({reason: 'the Claude API key is missing', fix: 'add', engine: 'api', retry: false, previous: 'free'});
  button('Switch back to Built-in AI').click(); await settle();
  refuse = false;
  assert.equal(toasts.at(-1).title, 'Built-in AI could not start just now.');
  assert.deepEqual(opened, ['ai']);
  assert.ok(fired.includes('pilot-ai-stay') && !fired.includes('pilot-ai-back'));
});

test('Claude Code that cannot run: "Open Claude Code settings" and Try again; Try again checks the plan once more and runs the press again ("I paid my subscription")', async () => {
  held({reason: "Claude Code can't run: sign in, or your plan has run out", fix: 'cli', engine: 'cli', retry: true, previous: 'free'});
  assert.deepEqual([...question().querySelectorAll('button')].map(item => item.textContent), ['Switch back to Built-in AI', 'Open Claude Code settings', 'Try again']);
  button('Try again').click(); await settle();
  assert.deepEqual(calls, ['verify'], 'the plan was checked again; nothing switched');
  assert.ok(fired.includes('pilot-ai-back'), 'the held press runs again (main asks again if it still cannot run)');
  assert.deepEqual(opened, []);
});
