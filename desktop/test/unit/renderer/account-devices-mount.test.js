// The list in Settings → Always on as it is mounted: its own wiring of Show, Try again, Drop and Sign out to the window's calls, with nothing of it swapped (the names of those calls: test/guards/rules/ipc.test.js).
/* global document */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import '../../../i18n/account-devices.js';

install();
const {mountDevices} = await import('../../../renderer/account-devices.js');   // its parts read `document` as they load
const tick = () => new Promise(done => setImmediate(done));

test('Show lists the refused changes; Try again, Drop and Sign out ask the app, and the list is drawn again', async () => {
  const spot = document.createElement('div'), asked = [];
  const pilot = {
    accountDevices: async () => (asked.push('devices'), {signedIn: true, ok: true, devices: [{id: 'd1', kind: 'mac', name: 'Made up', added: '2026-12-02T09:00:00Z', seen: '2027-01-01T08:00:00Z', this: true}], sync: {waiting: 0, refused: 1, notHere: false}}),
    accountRefused: async () => [{id: 7, table: 'applications', job: 'SRE · Demo', fields: ['stage'], why: 'invalid'}],
    accountRefusedAct: async (id, what) => (asked.push(`${what} ${id}`), {ok: true}),
    accountDeviceSignOut: async id => (asked.push(`out ${id}`), {ok: true}),
    accountSignIn: async () => ({ok: false}),
  };
  const doc = {getElementById: id => (id === 'account-devices' ? spot : null)};
  const button = label => spot.all().find(node => node.tagName === 'BUTTON' && node.textContent === label);
  await mountDevices(doc, pilot);
  for (const [press, said] of [['Try again', 'retry 7'], ['Drop', 'drop 7']]) {
    button('Show').click(); await tick();
    button(press).click(); await tick(); await tick();
    assert.deepEqual(asked.slice(-2), [said, 'devices']);
  }
  button('Sign out').click(); await tick(); await tick();
  assert.deepEqual(asked.slice(-2), ['out d1', 'devices']);
});
