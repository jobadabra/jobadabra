// A click the person makes in the live view that never reaches the page leaves a line in app.log saying why (A207).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerLiveViewHandlers} from '../lib/live-view-handlers.js';
import {watchPress} from '../lib/press-log.js';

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

test('journey: A226: a click dropped as scrolled is logged with where the picture and the page stood', async () => {
  const lines = [];
  const cdp = {send: async () => ({result: {value: {tag: 'button', scrollX: 0, scrollY: 2137, scale: 1}}})};
  const done = watchPress(cdp, {t: 'mouse', type: 'mousePressed', x: 4, y: 4, sx: 0, sy: 2041, zoom: 100}, line => lines.push(line));
  await done('page-scrolled', {pictureX: 0, pictureY: 2041, pageX: 0, pageY: 2137});
  assert.deepEqual([lines[0].why, lines[0].pictureY, lines[0].pageY], ['page-scrolled', 2041, 2137]);
});

test('journey: A226: three presses dropped in a row raise one alert, a sent one starts the count again', async () => {
  const {createPressCount} = await import('../lib/press-log.js'), told = [], count = createPressCount(why => told.push(why));
  const drop = {sent: false, why: 'page-scrolled'};
  for (const line of [drop, drop, {sent: true}, drop, drop]) count.add(line);
  assert.deepEqual(told, []);
  count.add(drop); count.add(drop);
  assert.deepEqual(told, ['page-scrolled']);
  assert.deepEqual(count.summary(), {sent: 1, dropped: 6});
});

test('journey: A226: clicks the app holds on purpose are counted and raise no alert', async () => {
  const {createPressCount} = await import('../lib/press-log.js'), told = [], count = createPressCount(why => told.push(why));
  for (const why of ['filling', 'sending', 'not-taking-input', 'filling']) count.add({sent: false, why});
  assert.deepEqual([told, count.summary()], [[], {sent: 0, dropped: 4}]);
});
