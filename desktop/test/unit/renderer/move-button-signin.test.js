// Guard: data. The button of the move appears and goes with this computer's sign-in, without a restart: the real handlers of both cards, a made-up site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {registerAccountDevices} from '../../../lib/account-devices-handlers.js';
import {registerMoveData} from '../../../lib/move-data-handlers.js';
import {createStorage} from '../../../lib/storage.js';

install();
const {document} = globalThis;
const {mountDevices} = await import('../../../renderer/account-devices.js');
const {mountMove} = await import('../../../renderer/move-data.js');
const turn = () => new Promise(resolve => setImmediate(resolve));

test('signing in brings the Move button, signing out takes it away', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-signin-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'notion', notionIds: {NOTION_PROFILE_PAGE_ID: 'profile-page'}});
  storage.setSecret('NOTION_TOKEN', 'ntn_test');
  const handlers = {}, ipcMain = {handle: (name, work) => { handlers[name] = work; }};
  const secrets = (token, account) => { storage.setSecret('JOBADABRA_DEVICE_TOKEN', token); storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', account); };
  const calls = {signedIn: each => ({token: each.secret('JOBADABRA_DEVICE_TOKEN'), account: each.secret('JOBADABRA_DEVICE_ACCOUNT')}), offered: async () => true,
    verify: async () => { secrets('DT1.me.x', 'acc_one'); return {ok: true}; }, list: async () => ({ok: true, devices: []}), signOut: async () => ({told: true})};
  registerAccountDevices({DEMO: false, dialog: {showMessageBox: async () => ({response: 0})}, getWindow: () => null, ipcMain, storage, calls, drop: async () => {}});
  registerMoveData({DEMO: false, ipcMain, storage, toWindow: () => {}, finish: async () => 'none', every: () => null, changes: async () => {},
    consent: {agreedWhole: () => true, consentState: async () => ({whole: true}), give: async () => ({ok: true})}});
  const pilot = Object.fromEntries(Object.keys(handlers).map(name => [name, (...given) => handlers[name](null, ...given)]));
  for (const id of ['account-devices', 'hosted-move', 'hosted-move-line']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
  const buttons = () => document.getElementById('hosted-move').querySelectorAll('button').length;
  await mountDevices(document, pilot);
  await mountMove(pilot);
  assert.equal(buttons(), 0);
  await pilot.accountSignIn('verify', {code: '123456'});
  await mountDevices(document, pilot);   // what the sign-in form does when it is done
  await turn(); await turn();
  assert.equal(buttons(), 1);
  await pilot.accountDeviceSignOut('me');
  await mountDevices(document, pilot);
  await turn(); await turn();
  assert.equal(buttons(), 0);
});
