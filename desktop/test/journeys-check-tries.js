// A check held for the person: opening its live view and clicking or typing in it tell the extension, so it looks again (ec749aec, 22 Dec 2026: the site's own reloads had used up every look).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerLiveViewHandlers} from '../lib/live-view-handlers.js';

test('journey: a site\'s check reloads by itself; the person opens the view and clicks, and only that is told as their own step', async () => {
  const handles = new Map(), told = [], click = {t: 'mouse', type: 'mousePressed', button: 'left', x: 4, y: 4};
  let busy = false;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-check-'));
  registerLiveViewHandlers({DEMO: false, storage: {path: name => path.join(root, name)}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {},
    page: async () => 'ws://127.0.0.1:9/devtools/page/A', filling: () => busy, getWindow: () => null, onPerson: (id, acted) => told.push([id, acted]),
    openCdp: async () => ({on: () => {}, send: async () => ({}), detach: async () => {}}), attach: async () => {}});
  const call = (name, ...args) => handles.get(name)(null, ...args);
  await call('liveOpen', 's1');
  assert.deepEqual(told, [['s1', false]], 'opening is not acting');
  await call('liveInput', 's1', {t: 'mouse', type: 'mouseMoved', x: 4, y: 4});
  await call('liveInput', 's1', click);
  await call('liveInput', 's1', {t: 'key', key: 'Enter'});   // within a moment of the click: the same try
  busy = true;
  await call('liveInput', 's2', click);
  assert.deepEqual(told, [['s1', false], ['s1', true]]);
});
