// Guard: privacy — signing this computer out asks first and does nothing on Cancel; another device is signed out by its own id only (lib/account-devices-handlers.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerAccountDevices} from '../../../lib/account-devices-handlers.js';

const DEVICES = [{id: 'here', this: true}, {id: 'there', this: false}];
function setup({response = 0, DEMO = false} = {}) {
  const handlers = {}, did = [], asked = [];
  const calls = {signedIn: () => ({token: 'made-up'}), list: async () => ({ok: true, devices: DEVICES}),
    signOut: async () => (did.push('signOut'), {ok: true, told: true}), remove: async (_, id) => (did.push(`remove ${id}`), {ok: true})};
  registerAccountDevices({DEMO, dialog: {showMessageBox: async (...args) => (asked.push(args.at(-1)), {response})}, getWindow: () => null, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage: {}, calls});
  return {sign: id => handlers.accountDeviceSignOut(null, id), list: () => handlers.accountDevices(), did, asked};
}

test('this computer is asked about first; Cancel signs nothing out', async () => {
  const one = setup({response: 1});
  assert.deepEqual(await one.sign('here'), {ok: false, cancelled: true});
  assert.equal(one.did.length, 0);
  assert.match(one.asked[0].detail, /Changes not sent yet stay on this computer/);
  assert.equal(one.asked[0].cancelId, 1);
});

test('after a yes this computer is signed out; another device goes without a question; an unknown id does nothing', async () => {
  const one = setup();
  assert.deepEqual(await one.sign('here'), {ok: true, self: true});
  assert.deepEqual(await one.sign('there'), {ok: true});
  assert.equal((await one.sign('nobody')).ok, false);
  assert.deepEqual([one.did, one.asked.length], [['signOut', 'remove there'], 1]);
});

test('demo mode lists made-up devices and signs nothing out', async () => {
  const one = setup({DEMO: true});
  assert.equal((await one.list()).devices.length, 3);
  await one.sign('demo-2');
  assert.equal(one.did.length, 0);
});
