// The open drawer follows its JOB when the session id changes, and never shows another application (seen live on 0.9.84, 21 Dec 2026: Continue jumped to another job).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
Object.defineProperty(Object.getPrototypeOf(globalThis.document.createElement('div')), 'childNodes', {configurable: true, get() { return this.children; }});
for (const name of ['setInterval', 'setTimeout']) { const real = globalThis[name]; globalThis[name] = (...args) => real(...args).unref(); }   // the pages' own timers must not keep the test alive
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => find(id) || (() => { const node = doc.createElement('div'); node.id = id; node.append(doc.createElement('span')); doc.body.append(node); return node; })();
Object.getPrototypeOf(doc.createElement('div')).querySelector ||= () => doc.createElement('span');
const item = (id, job) => ({id, kind: 'form', url: `https://jobs.example.test/${job}`, title: job, company: 'Northwind', status: 'done', note: '', startedAt: '2026-12-21T09:00:00Z', background: {mode: 'fill', state: 'needs_user_handoff'}});
let list = [];
globalThis.window.pilot = new Proxy({}, {get: (_, name) => async () => (name === 'sessions' ? list : null)});
const {refreshSessions} = await import('../../../renderer/pages/sessions.js');
const {renderSessionPage} = await import('../../../renderer/pages/session-log.js');
await import('../../quiet-menu.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const layer = doc.getElementById('ss-drawer-layer');

test('a new session id for the same job keeps the drawer on it; a job that is gone closes it', async () => {
  list = [item('other', 'other'), item('old', 'mine')];
  await refreshSessions();
  shared.openSessionId = 'old';
  layer.hidden = false;
  renderSessionPage();
  list = [item('other', 'other'), item('new', 'mine')];
  await refreshSessions();
  renderSessionPage();
  assert.deepEqual([shared.openSessionId, layer.hidden], ['new', false]);
  list = [item('other', 'other')];
  await refreshSessions();
  renderSessionPage();
  assert.equal(layer.hidden, true, 'never another job in the open drawer');
});

test('a session asked for before it is listed keeps the request: the job fallback does not take it back', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-12-21T12:00:00Z')});
  list = [item('a', 'first')];
  await refreshSessions();
  shared.openSessionId = 'a';
  layer.hidden = false;
  renderSessionPage();
  Object.assign(shared, {openSessionId: 'b', openWanted: {id: 'b', at: Date.parse('2026-12-21T12:00:00Z')}});
  renderSessionPage();
  assert.equal(shared.openSessionId, 'b');
});
