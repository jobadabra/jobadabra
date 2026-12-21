// The drawer's Submit, redrawn while a press is on its way, keeps Sending… and stays off (Codex review on #4917), through the real renderer over fictional IPC.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, find = doc.getElementById.bind(doc);
// tiny-dom has no outerHTML; action-row.js drawActions compares it to keep an unchanged button, so give it the parts that change here.
Object.defineProperty(Object.getPrototypeOf(doc.createElement('button')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${!!this.disabled}`; }});
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
globalThis.window.pilot = new Proxy({state: async () => ({settings: {}}), livePage: async () => ({open: true}), reviewRead: async () => ({ok: true, rows: [{id: 'page:0', label: 'Email', kind: 'text', value: 'a@example.test', readable: true, required: true}], saved: [], open: []})}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const {markSending} = await import('../../../renderer/ready-sending.js');
const item = {id: 'ready-1', kind: 'form', url: 'https://jobs.example.test/ready', company: 'Northwind',
  background: {mode: 'fill', state: 'ready_for_review', readyAt: 1, readyToSendAt: 1}};
const buttons = () => [...doc.querySelectorAll('button')].map(node => [node.textContent.trim(), !!node.disabled]);

test('a live page event redrawing the drawer while its Submit is on its way keeps saying Sending, never a second Submit', async t => {
  t.after(closeLive);
  const {liveEvent} = await import('../../../renderer/pages/session-live.js');
  const tick = () => new Promise(done => setImmediate(done));
  renderLive(item, {});
  liveEvent({session: item.id, message: {kind: 'needs', fields: 3, filled: 3, left: []}});
  await tick();
  const before = buttons();
  assert.ok(before.some(([label, off]) => label === 'Send' && !off), 'the answers read: Send, pressable ' + JSON.stringify(before));
  markSending(item.id);   // clock: relative ready-sending.js sending() compares against its own real clock (2 min)
  liveEvent({session: item.id, message: {kind: 'needs', fields: 3, filled: 3, left: [], active: 'Email'}});   // the page moves: the drawer redraws
  await tick();
  const after = buttons();
  assert.ok(!after.some(([label, off]) => label === 'Send' && !off), 'no Send to press again ' + JSON.stringify(after));
  // The band says the step and no button stands in for Send (the owner's approved pictures, 21 Dec 2026).
  assert.equal(document.getElementById('ss-next-title').textContent, 'Sending your application');
});
