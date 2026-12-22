// A108 (a view frozen on the form after a confirmed Send): the drawer writes one log line when the Send's status moves, with the pictures it painted and dropped,
// through the real renderer over fictional IPC. Codes and counts only (renderer/live-trace.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('button')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${!!this.disabled}`; }});
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
const lines = [];
globalThis.window.pilot = new Proxy({state: async () => ({settings: {}}), livePage: async () => ({open: true}), liveTrace: async (session, fact) => { lines.push({session, ...fact}); return true; },
  reviewRead: async () => ({ok: true, rows: [{id: 'page:0', label: 'Email', kind: 'text', value: 'a@example.test', readable: true, required: true}], saved: [], open: []})}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive, liveEvent} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const {markSending} = await import('../../../renderer/ready-sending.js');
const item = {id: 'ready-1', kind: 'form', url: 'https://jobs.example.test/ready', company: 'Northwind', background: {mode: 'fill', state: 'ready_for_review', readyAt: 1, readyToSendAt: 1}};
const tick = () => new Promise(done => setImmediate(done));

test('the Send\'s status moving writes one line, with the pictures that arrived while nobody was watching counted as dropped', async t => {
  t.after(closeLive);
  renderLive(item, {});
  liveEvent({session: item.id, message: {kind: 'needs', fields: 3, filled: 3, left: []}});
  await tick();
  const first = lines.at(-1);
  assert.deepEqual([first.session, first.why, first.status], [item.id, 'status', 'ready'], JSON.stringify(lines));
  for (let n = 0; n < 3; n++) liveEvent({session: item.id, message: {kind: 'frame', data: 'x', w: 1, h: 1}});   // the view was not asked to stream
  markSending(item.id);   // clock: relative ready-sending.js sending() compares against its own real clock (2 min)
  liveEvent({session: item.id, message: {kind: 'needs', fields: 3, filled: 3, left: [], active: 'Email'}});
  await tick();
  const sending = lines.at(-1);
  assert.deepEqual([sending.why, sending.status, sending.from, sending.to, sending.dropped, sending.painted], ['status', 'sending', 'hidden', 'hidden', 3, 0], JSON.stringify(lines));
  const count = lines.length;
  liveEvent({session: item.id, message: {kind: 'needs', fields: 3, filled: 3, left: [], active: 'Email'}});
  await tick();
  assert.equal(lines.length, count, 'a redraw with nothing moved writes nothing');
});
