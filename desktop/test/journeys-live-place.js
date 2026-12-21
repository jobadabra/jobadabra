// A session's live page starts at the first field once, then keeps the person's place (A79, A80): the app's live-view handler tells the viewer which opening it is.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerLiveViewHandlers} from '../lib/live-view-handlers.js';

test('scenario: a session\'s view starts at the first field once; opening it again (the window covered, the drawer back) keeps the place', async () => {
  const handles = new Map(), asked = [];
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {}, page: async () => 'ws://127.0.0.1:9/devtools/page/A',
    openCdp: async () => ({on() {}, detach: async () => {}}), filling: () => false, attach: async (_, __, options) => { asked.push(options.firstOpen); }});
  const open = (session) => handles.get('liveOpen')({sender: {}}, session);
  await open('s1'); await open('s1'); await open('s2');
  assert.deepEqual(asked, [true, false, true], 'the first opening of each session scrolls once; the same session again never does');
});

test('scenario: Open in form keeps the place the held page was scrolled to on its first opening; a plain first opening still starts at the first field (A134, A80)', async () => {
  const handles = new Map(), asked = [];
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {}, page: async () => 'ws://127.0.0.1:9/devtools/page/A',
    openCdp: async () => ({on() {}, detach: async () => {}}), filling: () => false, attach: async (_, __, options) => { asked.push(options.firstOpen); }});
  const open = (session, options) => handles.get('liveOpen')({sender: {}}, session, options);
  await open('p1', {keepPlace: true}); await open('p2');
  assert.deepEqual(asked, [false, true], 'the press that found its field keeps the place; a fresh opening scrolls to the first field');
});
