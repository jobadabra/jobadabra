// "Cancel the move": a move stopped while copying keeps our site refusing the iPhone and this computer's copy until it ends. Guard: data — never offered once the commit was sent, and nothing leaves this computer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, test} from 'node:test';
import {FOLDER} from '../../../lib/home-move.js';
import {registerMoveData} from '../../../lib/move-data-handlers.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const HALF = {id: 'move-1', account: 'acc-1', to: 'server', state: 'copying'};

function computer(serverMove = HALF, store = 'notion') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-cancel-move-')), handlers = {};
  const mine = {store, serverMove};
  const secrets = {JOBADABRA_DEVICE_TOKEN: 'JPD1.device.made-up', JOBADABRA_DEVICE_ACCOUNT: 'acc-1'};
  const storage = {dir, path: name => path.join(dir, name), settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => secrets[name] || ''};
  fs.mkdirSync(storage.path(FOLDER), {recursive: true});
  fs.writeFileSync(storage.path('cv.pdf'), 'made up');
  registerMoveData({DEMO: false, ipcMain: {handle: (name, run) => { handlers[name] = run; }}, storage, toWindow: () => {}, finish: async () => 'waiting', changes: async () => 0, every: () => ({})});
  return {mine, handlers, storage};
}
/** Our site with the half copy: the phone and this computer's copy get 503 until it is dropped, as the live one does. */
function site({offline = false} = {}) {
  const held = {state: 'moving', asked: []};
  held.fetch = async (url, init = {}) => {
    const route = new URL(url).pathname;
    if (route !== '/api/store/move') return held.state === 'mac' ? Response.json({ok: true}) : Response.json({ok: false, error: 'later'}, {status: 503});
    if (offline) throw new Error('offline');
    held.asked.push(JSON.parse(init.body).do);
    if (JSON.parse(init.body).do === 'drop') held.state = 'mac';
    return Response.json({ok: true, state: held.state});
  };
  return held;
}
const copies = async () => [(await fetch('https://site/api/phone-copy')).status, (await fetch('https://site/api/hosted/inbox')).status];

test('cancelled: the half copy is dropped, the iPhone and the copy work again, and this computer keeps everything', async () => {
  const ours = site();
  globalThis.fetch = ours.fetch;
  const {mine, handlers, storage} = computer();
  assert.deepEqual(await copies(), [503, 503]);
  assert.equal((await handlers.moveDataCancel()).ok, true);
  assert.deepEqual([ours.asked, await copies()], [['drop'], [200, 200]]);
  assert.deepEqual([mine.store, mine.serverMove, fs.existsSync(storage.path(FOLDER)), fs.existsSync(storage.path('cv.pdf'))], ['notion', undefined, false, true]);
});

test('offline it says it could not, and the move is still there to finish or cancel', async () => {
  globalThis.fetch = site({offline: true}).fetch;
  const {mine, handlers} = computer();
  assert.deepEqual([(await handlers.moveDataCancel()).ok, mine.serverMove], [false, HALF]);
});

test('never once the commit was sent: nothing is asked of our site', async () => {
  for (const state of ['commit', 'done', 'drop']) {
    const ours = site();
    globalThis.fetch = ours.fetch;
    const {mine, handlers} = computer({...HALF, state}, 'server');
    assert.equal((await handlers.moveDataCancel()).ok, false, state);
    assert.deepEqual([ours.asked, mine.serverMove.state], [[], state]);
  }
});

test('the Cancel button stays whatever else is switched on, and never one that could only fail', async () => {
  for (const more of [{telegramCloud: {on: true}}, {cloud: {repo: 'me/repo'}}]) {
    const {mine, handlers} = computer();
    Object.assign(mine, more);
    const shown = await handlers.moveData();
    assert.deepEqual([shown.offered, shown.now], [true, {state: 'stopped', cancel: true, only: true}], JSON.stringify(more));
  }
  const {handlers, storage} = computer();
  storage.secret = () => '';
  assert.notEqual((await handlers.moveData()).now?.cancel, true, 'signed out, or another account: the drop would not be sent');
});
