// A click the person makes in the live view that never reaches the page leaves a line in app.log saying why (A207).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerLiveViewHandlers} from '../lib/live-view-handlers.js';

test('journey: a list that would not open: each click the app kept from the page is logged with its reason', async () => {
  const handles = new Map(), lines = [], inputs = [], click = {t: 'mouse', type: 'mousePressed', button: 'left', x: 4, y: 4};
  let busy = false;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-press-'));
  registerLiveViewHandlers({DEMO: false, storage: {path: name => path.join(root, name)}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {},
    page: async () => 'ws://127.0.0.1:9/devtools/page/A', filling: () => busy, getWindow: () => null, log: (area, message, fields) => lines.push([message, fields?.why]),
    openCdp: async () => ({on: () => {}, send: async () => ({}), detach: async () => {}}),
    attach: async channel => { channel.onMessage(message => inputs.push(message)); }});
  const call = (name, ...args) => handles.get(name)(null, ...args), presses = () => lines.filter(([message]) => message === 'live view press').map(([, why]) => why);
  await call('liveInput', 's1', click);
  await call('liveOpen', 's1');
  busy = true;
  await call('liveInput', 's1', click);
  await call('liveInput', 's1', {t: 'key', key: 'a'});
  busy = false;
  await call('liveTrace', 's1', {press: 'picture-moved'});
  await call('liveInput', 's1', click);
  assert.deepEqual(presses(), ['no-view', 'filling', 'picture-moved'], 'typing is never logged');
  assert.equal(inputs.length, 1, 'only the click the page may have is passed on');
});
