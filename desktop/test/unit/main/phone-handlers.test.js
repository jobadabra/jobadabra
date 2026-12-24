// Guard: privacy — without it the window could be handed a phone's key or the code's secret as text, or the row could show while our site has the feature off (lib/phone-handlers.js). Made-up data; the demo never calls the site.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerPhoneHandlers} from '../../../lib/phone-handlers.js';
import {phoneName} from '../../../lib/phone-model.js';

const wired = options => { const on = {}; registerPhoneHandlers({ipcMain: {handle: (name, run) => { on[name] = (...args) => run({}, ...args); }}, setTimer: () => ({}), ...options}); return on; };
const link = more => ({view: () => ({ok: true, phones: [], telling: false, max: 3}), offered: async () => false, settle: async () => {}, sync: async () => {}, ...more});

test('the row shows only when the site has it on, or while there is a phone or a disconnect to finish', async () => {
  assert.equal((await wired({link: link()}).phoneState()).offered, false);
  assert.equal((await wired({link: link({offered: async () => true})}).phoneState()).offered, true);
  for (const view of [{ok: true, phones: [{id: 'a', model: 'iPhone17,3'}], telling: false}, {ok: true, phones: [], telling: true}, {ok: false, phones: [], telling: false}]) assert.equal((await wired({link: link({view: () => view})}).phoneState()).offered, true);
});
test('the window gets the code as a drawing, never as text, and a phone by the name people know', async () => {
  const on = wired({link: link({begin: async agreed => ({ok: true, text: 'jobadabra-form://connect#LINK.SECRET', ends: 'x', agreed}), look: async () => ({step: 'number', number: '1', model: 'iPhone17,3'})})});
  const begun = await on.phoneBegin(1); assert.ok(!JSON.stringify(begun).includes('SECRET')); assert.equal(begun.code.length, begun.code[0].length);
  assert.equal((await on.phoneLook()).name, 'iPhone 16');
  assert.deepEqual(['iPhone18,4', 'iPhone99,9', '<b>x</b>', 'constructor', undefined].map(phoneName), ['iPhone Air', 'iPhone', 'iPhone', 'iPhone', 'iPhone']);
});
test('it settles what is owed, then sends a changed copy, at the start; the demo does neither', async () => {
  const done = [], real = link({settle: async () => { done.push('settle'); }, sync: async () => { done.push('sync'); }});
  wired({link: real}); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(done, ['settle', 'sync']);
  const on = wired({link: real, DEMO: true}); await new Promise(resolve => setImmediate(resolve)); assert.equal(done.length, 2); assert.equal((await on.phoneBegin(1)).ok, true);
});
