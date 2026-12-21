// Guard: safety — the live page in its own window (lib/live-window.js, lib/live-view-handlers.js): one window, our own page only, the picture goes to the window that shows it, and closing it gives
// the page back to the drawer. Fakes only: no window opens, no browser.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createLiveWindow, sweepOldWindows} from '../../../lib/live-window.js';
import {registerLiveViewHandlers} from '../../../lib/live-view-handlers.js';

class FakeWindow extends EventEmitter {
  constructor(options) {
    super(); this.options = options; this.gone = false; this.sent = []; this.fronted = 0;
    this.webContents = Object.assign(new EventEmitter(), {setWindowOpenHandler: fn => { this.opens = fn; }, isDestroyed: () => this.gone, send: (...said) => this.sent.push(said)});
    FakeWindow.all.push(this);
  }
  isDestroyed() { return this.gone; }
  isMinimized() { return false; }
  show() { this.fronted += 1; }
  focus() {}
  loadFile(file, options) { this.loaded = [file.replace(/\\/g, '/'), options.query]; }
  close() { if (this.gone) return; this.gone = true; this.emit('closed'); }
}
const windows = (extra = {}) => { FakeWindow.all = []; const back = [], main = new FakeWindow({}); FakeWindow.all = []; return {main, back, live: createLiveWindow({BrowserWindow: FakeWindow, here: '/app', getMain: () => main, onClosed: id => back.push(id), ...extra})}; };

test('one window at a time: the same page comes forward, another page replaces it, and the main window takes it along', () => {
  const {main, back, live} = windows();
  live.open('s1', 'Acme · Engineer');
  const [first] = FakeWindow.all;
  assert.deepEqual(first.loaded, ['/app/renderer/live-window.html', {session: 's1'}]);
  assert.deepEqual([first.options.webPreferences.sandbox, first.options.webPreferences.contextIsolation, first.options.webPreferences.nodeIntegration, first.opens()], [true, true, false, {action: 'deny'}]);
  live.open('s1', 'Acme · Engineer');
  assert.deepEqual([FakeWindow.all.length, first.fronted, back], [1, 1, []]);
  live.close('other');
  assert.equal(live.session(), 's1', 'only its own session closes it');
  live.open('s2', 'Beta · Engineer');
  assert.deepEqual([first.gone, live.session(), back], [true, 's2', ['s1']]);
  main.close();
  assert.deepEqual([live.session(), back], ['', ['s1', 's2']]);
});

test('the window that shows the page gets its picture; the drawer closing its own view leaves it alone; the drawer takes it back', async () => {
  let filling = false;
  const {live} = windows(), handles = new Map(), toMain = [], channels = [];
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: (...said) => toMain.push(said), page: async () => 'ws://127.0.0.1:9/devtools/page/A',
    openCdp: async () => ({on() {}, detach: async () => {}}), liveWindow: live, filling: () => filling, attach: async channel => { const row = {closed: false, input: [], send: channel.send}; channel.onMessage(message => row.input.push(message)); channel.onClose(() => { row.closed = true; }); channels.push(row); }});
  const drawer = {sender: {}}, call = (name, event, ...args) => handles.get(name)(event, ...args);
  await call('liveOpen', drawer, 's1');
  assert.deepEqual(await call('liveWindowOpen', drawer, 's1', 'Acme'), {ok: true});
  const own = {sender: FakeWindow.all[0].webContents};
  assert.deepEqual(await call('liveOpen', own, 's1'), {ok: true});
  assert.deepEqual(channels.map(row => row.closed), [true, false], 'one viewer: the newest open takes the picture');
  channels[1].send({kind: 'frame', data: 'x'});
  assert.deepEqual([FakeWindow.all[0].sent, toMain], [[['liveEvent', {session: 's1', message: {kind: 'frame', data: 'x'}}]], []]);
  await call('liveClose', drawer, 's1');
  assert.equal(channels[1].closed, false, 'leaving the page in the app does not stop the window');
  await call('liveInput', own, 's1', {t: 'key', key: 'a'});
  assert.deepEqual(channels[1].input, [{t: 'key', key: 'a'}]);
  filling = true;
  await call('liveInput', own, 's1', {t: 'key', key: 'b'});
  assert.equal(channels[1].input.length, 1, 'no hands on a form the app is filling or sending');
  await call('liveOpen', drawer, 's1');
  assert.deepEqual(channels.map(row => row.closed), [true, true, false]);
  channels[2].send({kind: 'frame', data: 'y'});
  assert.equal(toMain.length, 1, 'back in the drawer');
  await call('liveWindowClose', drawer, 's1');
  assert.equal(await call('liveWindowSession', drawer), '');
});

test('closing the window ends its stream when the drawer has moved on, and leaves a stream the drawer took back', async () => {
  let views = null;
  const {live} = windows({onClosed: (id, owner) => views.retireOwnedBy(id, owner)}), handles = new Map(), channels = [];
  views = registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow() {}, page: async () => 'ws://127.0.0.1:9/devtools/page/A',
    openCdp: async () => ({on() {}, detach: async () => {}}), liveWindow: live, attach: async channel => { const row = {closed: false}; channel.onMessage(() => {}); channel.onClose(() => { row.closed = true; }); channels.push(row); }});
  const drawer = {sender: {}}, call = (name, event, ...args) => handles.get(name)(event, ...args);
  await call('liveWindowOpen', drawer, 's1', 'Acme');
  const [win] = FakeWindow.all, own = {sender: win.webContents};
  await call('liveOpen', own, 's1');
  await call('liveClose', drawer, 's1');
  win.close();
  assert.deepEqual(channels.map(row => row.closed), [true], 'the last viewer left: the stream ends');
  await call('liveWindowOpen', drawer, 's1', 'Acme');
  await call('liveOpen', {sender: FakeWindow.all[1].webContents}, 's1');
  await call('liveOpen', drawer, 's1');
  FakeWindow.all[1].close();
  assert.deepEqual(channels.map(row => row.closed), [true, true, false], 'the drawer has the page: closing the window leaves it');
});

test('an earlier version\'s form windows: a profile a day old is removed with its sign-in cookies, a newer one may still be open and stays', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-old-windows-')), now = Date.UTC(2026, 11, 21, 12), storage = {path: name => path.join(dir, name)};
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  sweepOldWindows(storage, () => now);   // none was ever opened: nothing to do
  for (const [name, hours] of [['old', 25], ['open', 2]]) {
    const at = path.join(dir, 'form-windows', name);
    fs.mkdirSync(at, {recursive: true}); fs.writeFileSync(path.join(at, 'Cookies'), 'x');
    fs.utimesSync(at, new Date(now - hours * 3600000), new Date(now - hours * 3600000));
  }
  sweepOldWindows(storage, () => now);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'form-windows')), ['open']);
});

test('a session\'s view starts at the first field once; opening it again (the window covered, the drawer back) keeps the place', async () => {
  const handles = new Map(), asked = [];
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {}, page: async () => 'ws://127.0.0.1:9/devtools/page/A',
    openCdp: async () => ({on() {}, detach: async () => {}}), filling: () => false, attach: async (_, __, options) => { asked.push(options.firstOpen); }});
  const open = (session) => handles.get('liveOpen')({sender: {}}, session);
  await open('s1'); await open('s1'); await open('s2');
  assert.deepEqual(asked, [true, false, true], 'the first opening of each session scrolls once; the same session again never does');
});
