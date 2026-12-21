// A97 (0.9.85, seen live): the Technical log of a form filled in Jobadabra's hidden browser was Claude's empty terminal, and said "This session has ended" while the form was being reopened.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
for (const name of ['setTimeout', 'setInterval']) { const real = globalThis[name]; globalThis[name] = (...args) => { const timer = real(...args); timer?.unref?.(); return timer; }; }   // the pages' own clocks must not keep the test alive
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => { const old = find(id); if (old) return old; const node = Object.assign(doc.createElement('div'), {id}); doc.body.append(node); return node; };
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});
const {formLogText, renderFormLog, renderSteps} = await import('../../../renderer/pages/session-steps.js');
const at = id => doc.getElementById(id);

test('A97: the log of a hidden form is its own steps, with no terminal and never "This session has ended"', () => {
  const item = {id: 'h', kind: 'form', status: 'running', live: false, background: {mode: 'fill', state: 'filling'}, journal: [{at: 1, text: 'Opened the form'}, {at: 2, text: 'Putting back your answers'}]};
  at('ss-offline').hidden = false;
  assert.equal(renderFormLog(item), true);
  assert.deepEqual([...at('ss-transcript').querySelectorAll('li')].map(line => line.textContent.split(' · ')[0]), ['Opened the form', 'Putting back your answers']);
  assert.deepEqual([at('ss-transcript').hidden, at('ss-terminal').hidden, at('ss-offline').hidden], [false, true, true]);
});

test('A97: after a restart its log still has words, and a Claude conversation keeps its terminal', () => {
  assert.equal(renderFormLog({id: 'r', kind: 'form', status: 'done', background: {mode: 'fill', state: 'needs_user_handoff'}, startedAt: '2026-12-22T01:00:00Z'}), true);
  assert.ok(at('ss-transcript').querySelectorAll('li').length > 0);
  at('ss-terminal').hidden = false;
  assert.equal(renderFormLog({id: 'c', kind: 'claude', status: 'running'}), false);
  assert.equal(at('ss-terminal').hidden, false);
});

test('A97: folded, the log says its last step, not "Starting…"; a new step reaches the open log; Copy log has the steps', () => {
  const item = {id: 'h', kind: 'form', status: 'running', background: {mode: 'fill', state: 'filling'}, journal: [{at: 1, text: 'Opened the form'}]};
  at('ss-log-last').textContent = '> Starting…';
  renderFormLog(item);
  assert.match(at('ss-log-last').textContent, /^> Opened the form/);
  renderSteps({...item, journal: [...item.journal, {at: 2, text: 'Filled 6 of 8 fields'}]});
  assert.equal(at('ss-transcript').querySelectorAll('li').length, 2);
  assert.match(at('ss-log-last').textContent, /^> Filled 6 of 8 fields/);
  assert.match(formLogText(item), /^Opened the form/);
});
