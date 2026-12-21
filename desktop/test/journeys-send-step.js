// J-send: while a Send is at work the window's session list says its step, the stored run never holds it, and it ends with the Send (owner, 21 Dec 2026: a Send that said nothing for tens of seconds).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {setSend} from '../lib/send-step.js';
import {registerLiveViewHandlers} from '../lib/live-view-handlers.js';

test('J-send: the session list follows a Send from the press to its click, and a second press joins it', async () => {
  terminals._reset();
  const {id} = terminals.startForm({id: 'send-j', url: 'https://jobs.example.test/role', company: 'Fictional employer'});
  terminals.record(id).background = {mode: 'fill', state: 'ready_for_review'};
  const listed = () => terminals.list().find(item => item.id === id).background.send?.step || '';
  const handles = new Map(), seen = [], clicks = [], joined = [];
  let clicked = false;
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {}, dialog: {}, log: () => {}, clock: () => 1000,
    page: async () => 'ws://127.0.0.1:9/devtools/page/A', submitControl: async (_id, press) => (press ? press() : clicked ? '' : 'Send'), openCdp: async () => ({detach: async () => {}}),
    review: {tell: () => {}}, beingSent: () => clicked, sendStep: (session, send) => { setSend(session, send); seen.push(listed()); },
    core: {pageFacts: async () => ({fields: 1, filled: 1, left: [], active: ''}), pressText: async () => { joined.push(handles.get('liveSubmit')(null, id)); await new Promise(done => setImmediate(done)); clicks.push('click'); clicked = true; return {ok: true}; }}});
  assert.equal((await handles.get('liveSubmit')(null, id)).ok, true);
  assert.deepEqual([clicks.length, seen.filter(Boolean)[0], seen.includes('pressing'), (await joined[0]).ok], [1, 'checking', true, true], seen.join(','));
  assert.equal(listed(), '', 'nothing outlives the Send');
  assert.equal(terminals.record(id).background.send, undefined, 'the stored run never holds it');
});
