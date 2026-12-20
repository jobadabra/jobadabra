// Ending an application from its drawer closes the drawer. Why (20 Dec 2026, seen when Remove was tried in the demo app): the drawer stayed open on the next job of the list, with that job's
// main button where Remove had been, so a second press would have acted on another application.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
for (const name of ['setInterval', 'setTimeout']) { const real = globalThis[name]; globalThis[name] = (...args) => real(...args).unref(); }   // the pages' own timers must not keep the test alive
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => find(id) || (() => { const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; })();
const jobsView = Object.assign(doc.createElement('div'), {hidden: true}), query = doc.querySelector.bind(doc);
doc.querySelector = selector => (selector === '.view[data-view="jobs"]' ? jobsView : query(selector));
const answers = {sessionSkip: {ok: true, closed: true}, sessionCancel: {ok: true, closed: true}, sessionFinish: {ok: true}};
globalThis.window.pilot = new Proxy({}, {get: (_, name) => async () => answers[name] ?? (name === 'sessions' ? [] : null)});
const {cancelSession, removeSession, skipSession} = await import('../../../renderer/pages/session-actions.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const item = {id: 'ended', kind: 'form', url: 'https://jobs.example.test/1', title: 'Analyst', company: 'Northwind', background: {state: 'needs_user_handoff', reason: 'posting_gone'}};

for (const [name, end] of [['Remove', skipSession], ['Cancel application', cancelSession], ['Close', removeSession]]) {
  test(`${name}: the ended application's drawer closes; another open application's stays`, async () => {
    const layer = doc.getElementById('ss-drawer-layer');
    for (const [open, hidden] of [[item.id, true], ['other', false]]) {
      layer.hidden = false;
      shared.openSessionId = open;
      await end(item);
      assert.equal(layer.hidden, hidden, `open: ${open}`);
    }
  });
}
