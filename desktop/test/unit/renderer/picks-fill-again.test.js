// Continue in the drawer with the options of a "pick all that apply" question ticked: they never travel or are saved as text (Claude review on #5041), through the real renderer over fictional IPC.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, find = doc.getElementById.bind(doc), calls = [];
let open = true;
// The stand-in page has no outerHTML: without it action-row.js takes every button for the same one and keeps the old words.
Object.defineProperty(Object.getPrototypeOf(doc.createElement('div')), 'outerHTML', {configurable: true, get() { return `${this.className}|${this.textContent}`; }});
doc.getElementById = id => {
  const old = find(id);
  if (old) return old;
  const node = doc.createElement('div');
  node.id = id;
  doc.body.append(node);
  return node;
};
globalThis.window.pilot = new Proxy({
  state: async () => ({settings: {}}),
  livePage: async () => ({open}),
  sessionAnswerHeld: async (id, answers) => { calls.push(['inPage', answers]); return {ok: false, gone: true}; },
  keepAnswer: async (question, value) => { calls.push(['saved', question, value]); return {ok: true, saved: true}; },
}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive, liveEvent} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

test('Continue on a form that closed under the person\'s picks saves the typed answer only, and the form is filled again', async t => {
  t.after(closeLive);
  const tools = ['Excel', 'Python (pandas, NumPy)', 'SQL'];
  const item = {id: 'held', kind: 'form', url: 'https://jobs.example.test/held', company: 'Northwind', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1,
    pending: ['Tools', 'Notice period'], asks: [{key: 'g-1', label: 'Tools', type: 'checkbox-group', multiple: true, pickable: true, options: tools}, {key: 'n', label: 'Notice period', type: 'text', options: []}]}};
  const on = {again: async () => { calls.push(['again']); }, toast: () => {}}, buttons = () => [...doc.querySelectorAll('button')];
  renderLive(item, on);
  const menu = buttons().find(button => button.className.includes('select-button'));
  assert.ok(menu, 'positive control: the options are asked in the drawer while the page is held');
  menu.click();
  const list = doc.querySelector('.ui-multi');
  list.listeners.click[0]({target: [...list.querySelectorAll('button')].find(one => one.dataset.id === 'Python (pandas, NumPy)')});
  assert.match(menu.textContent, /Python \(pandas, NumPy\)/, 'picked, not written yet');
  const typed = [...doc.querySelectorAll('input, textarea')].find(input => /Notice/.test(input.getAttribute('aria-label') || '')) || doc.querySelectorAll('input, textarea')[0];
  typed.value = 'One month';
  typed.dispatchEvent?.({type: 'input', target: typed});
  for (const heard of typed.listeners?.input || []) heard({target: typed});
  open = false;
  liveEvent({session: item.id, message: {kind: 'closed'}});
  await settle();
  const again = buttons().find(button => button.textContent === 'Continue');
  assert.ok(again, buttons().map(button => button.textContent).join(' | '));
  again.run({currentTarget: again}); await settle();   // the stand-in's click names no target
  assert.deepEqual(calls.filter(([kind]) => kind !== 'inPage'), [['saved', 'Notice period', 'One month'], ['again']]);
  assert.doesNotMatch(JSON.stringify(calls), /\[\\+"/, 'no list as text anywhere');
});
