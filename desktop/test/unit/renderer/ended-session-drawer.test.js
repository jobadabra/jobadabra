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
const {tabClosed, tabPhase} = await import('../../../renderer/session-state.js');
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

// Why (20 Dec 2026, found by ar): with the tab closed, a job that takes applications by email said "The form tab is no longer open · Reopen form". It never had a form; what to do (the address) must stay.
test('a job that takes applications by email has no form tab to lose: what to do stays, whatever Chrome says', () => {
  const started = Date.parse('2026-12-20T09:00:00Z'), now = started + 600000, form = {id: 'm1', kind: 'form', status: 'done', url: 'https://jobs.example.test/1', startedAt: new Date(started).toISOString()};
  const closed = {known: true, ids: []}, unsure = {known: true, ids: [], unsure: ['m1']}, silent = {known: false, ids: []};
  const says = item => [tabClosed(item, closed, true, now), ...[unsure, silent].map(open => tabPhase(item, open, 600000, now))];
  assert.deepEqual(says(form), [true, 'lost', 'silent'], 'the control: a form says so');
  assert.deepEqual(says({...form, stuck: 'email'}), [false, '', '']);
});
