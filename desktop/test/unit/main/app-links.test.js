// Desktop email links open a fixed view after the renderer is ready, on cold and warm launches.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {installAppLinks} from '../../../lib/app-links.js';

function world(argv = []) {
  const app = new EventEmitter(), ipcMain = new EventEmitter(), sent = [], calls = [];
  const webContents = {}, window = {webContents, isDestroyed: () => false, isMinimized: () => true, restore: () => calls.push('restore'), show: () => calls.push('show'), focus: () => calls.push('focus')};
  app.isPackaged = true; app.setAsDefaultProtocolClient = scheme => calls.push(scheme);
  app.whenReady = () => Promise.resolve();
  let current = window;
  installAppLinks({app, ipcMain, argv, getWindow: () => current, createWindow: () => { current = window; }, toWindow: (...args) => sent.push(args)});
  const ready = () => ipcMain.emit('appLinksReady', {sender: webContents});
  return {app, ipcMain, sent, calls, ready, window};
}

test('cold launch queues Jobs until the window registers its target listener', async () => {
  const w = world(['app.exe', 'jobadabra://jobs']);
  await Promise.resolve();
  assert.ok(w.calls.includes('jobadabra'));
  assert.deepEqual(w.sent, []);
  w.ready();
  assert.deepEqual(w.sent, [['openTarget', {view: 'jobs'}]]);
});

test('macOS open-url and Windows second-instance links restore the app and select their view', async () => {
  const w = world(); await Promise.resolve(); w.ready();
  let prevented = false;
  w.app.emit('open-url', {preventDefault: () => { prevented = true; }}, 'jobadabra://jobs');
  w.app.emit('second-instance', {}, ['app.exe', 'jobadabra://sessions']);
  w.app.emit('open-url', {preventDefault() {}}, 'jobadabra://interviews');   // the Monday report's [Open] (src/ai/try_line.py)
  w.app.emit('open-url', {preventDefault() {}}, 'jobadabra://activity');   // the daily mail's "Full report" of the week
  assert.equal(prevented, true);
  assert.deepEqual(w.sent, [['openTarget', {view: 'jobs'}], ['openTarget', {view: 'sessions'}], ['openTarget', {view: 'interviews'}], ['openTarget', {activity: true}]]);
  assert.ok(w.calls.includes('restore') && w.calls.includes('focus'));
});

test('a link of the daily message names one item by its opaque id, on Jobs only', async () => {
  const w = world(); await Promise.resolve(); w.ready();
  for (const id of ['0123456789abcdef', 'a'.repeat(32)]) w.app.emit('open-url', {preventDefault() {}}, `jobadabra://jobs/${id}`);
  assert.deepEqual(w.sent, [['openTarget', {view: 'jobs', item: '0123456789abcdef'}], ['openTarget', {view: 'jobs', item: 'a'.repeat(32)}]]);
});

test('external links cannot execute commands or navigate to arbitrary pages', async () => {
  const w = world(); await Promise.resolve(); w.ready();
  for (const url of ['https://jobs', 'jobadabra://settings', 'jobadabra://jobs/other', 'jobadabra://jobs?run=1', 'jobadabra://jobs/0123456789abcdef/x', 'jobadabra://jobs/0123456789ABCDEF', 'jobadabra://sessions/0123456789abcdef', 'jobadabra://jobs/0123456789abcdef?run=1', 'jobadabra://user@jobs']) w.app.emit('open-url', {preventDefault() {}}, url);
  assert.deepEqual(w.sent, []);
});

test('packaged Mac and Windows installers register the same scheme the handler accepts', () => {
  const {build} = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(build.protocols, [{name: 'Jobadabra', schemes: ['jobadabra']}]);
});

test('a packaged test run records protocol registration before startup instead of changing the host', async () => {
  const before = process.env.JOBADABRA_E2E, oldLog = globalThis.__jpHost;
  process.env.JOBADABRA_E2E = '1'; globalThis.__jpHost = [];
  try {
    const w = world(); await Promise.resolve();
    assert.ok(!w.calls.includes('jobadabra'), 'the real OS registration is never called');
    assert.deepEqual(globalThis.__jpHost.map(entry => entry.api), ['app.setAsDefaultProtocolClient']);
  } finally {
    if (before === undefined) delete process.env.JOBADABRA_E2E; else process.env.JOBADABRA_E2E = before;
    globalThis.__jpHost = oldLog;
  }
});
