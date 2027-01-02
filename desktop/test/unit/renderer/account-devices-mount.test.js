// The list in Settings → Data & backup as it is mounted: its own wiring of Show, Try again, Drop and Sign out to the window's calls, with nothing of it swapped (the names of those calls: test/guards/rules/ipc.test.js).
/* global document */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import '../../../i18n/account-devices.js';

install();
const {mountDevices, signInWaits} = await import('../../../renderer/account-devices.js');   // its parts read `document` as they load
const tick = () => new Promise(done => setImmediate(done));

test('Show lists the refused changes; Try again, Drop and Sign out ask the app, and the list is drawn again', async () => {
  const spot = document.createElement('div'), waits = document.createElement('div'), asked = [];
  const pilot = {
    accountDevices: async () => (asked.push('devices'), {signedIn: true, ok: true, devices: [{id: 'd1', kind: 'mac', name: 'Made up', added: '2026-12-02T09:00:00Z', seen: '2027-01-01T08:00:00Z', this: true}], sync: {waiting: 0, refused: 1, notHere: false}}),
    accountRefused: async () => [{id: 7, table: 'applications', job: 'SRE · Demo', fields: ['stage'], why: 'invalid'}],
    accountRefusedAct: async (id, what) => (asked.push(`${what} ${id}`), what === 'drop' ? {ok: false, message: 'Not dropped'} : {ok: true}),
    accountDeviceSignOut: async id => (asked.push(`out ${id}`), {ok: true}),
    accountSignIn: async () => ({ok: false}),
  };
  const doc = {getElementById: id => ({'account-devices': spot, 'account-sync': waits})[id] || null};
  const button = label => [...waits.all(), ...spot.all()].find(node => node.tagName === 'BUTTON' && node.textContent === label);
  await mountDevices(doc, pilot);
  for (const [press, said] of [['Try again', 'retry 7'], ['Drop', 'drop 7']]) {
    button('Show').click(); await tick();
    button(press).click(); await tick(); await tick();
    assert.deepEqual(asked.slice(-2), [said, 'devices']);
  }
  assert.match(waits.textContent, /didn.t accept: 1.*Not dropped/s);
  assert.doesNotMatch(spot.textContent, /accept|Not dropped/, 'the devices are only devices');
  button('Sign out').click(); await tick(); await tick();
  assert.deepEqual(asked.slice(-2), ['out d1', 'devices']);
});

// The two steps of the sign-in (owner, 2 Jan 2027): the address, filled in when it is known, then six boxes over one real field.
test('the address is filled in, the six boxes take a pasted code, Enter signs in, and both small links work', async () => {
  const spot = document.createElement('div'), asked = [];
  let signedIn = false;
  const pilot = {
    accountDevices: async () => (signedIn ? {signedIn: true, ok: true, devices: [], sync: {}} : {signedIn: false, offered: true}),
    accountSignIn: async (step, body) => { asked.push([step, body]); if (step === 'verify') signedIn = true; return {ok: true, ask: 'a1', minutes: 10}; },
  };
  const doc = {getElementById: id => (id === 'account-devices' ? spot : null), dispatchEvent() {}};
  const find = (tag, label) => spot.all().find(node => node.tagName === tag && (label === undefined || node.textContent === label));
  await mountDevices(doc, pilot, '', () => 'alex@example.com');
  assert.equal(find('INPUT').value, 'alex@example.com');
  find('BUTTON', 'Send code').click(); await tick();
  assert.match(spot.textContent, /If this address has an account, we sent a code to alex@example\.com\./);
  assert.match(spot.textContent, /Valid 10 minutes\. Nothing came\? Check the address\./);
  assert.equal(find('BUTTON', 'Send code'), undefined, 'one step at a time');
  find('A', 'Send again').click(); await tick();
  assert.deepEqual(asked.map(([step]) => step), ['start', 'start']);
  find('A', 'Use another address').click();
  assert.equal(signInWaits({getElementById: () => spot}), false, 'the address step holds back no newer answer');
  find('BUTTON', 'Send code').click(); await tick();
  assert.equal(signInWaits({getElementById: () => spot}), true);
  const code = find('INPUT');
  code.value = '407 123'; code.dispatch('input');
  assert.deepEqual([code.value, spot.querySelector('.code-boxes').querySelectorAll('span').map(box => box.textContent).join('')], ['407123', '407123']);
  code.dispatch('keydown', {key: 'Enter'}); await tick(); await tick();
  assert.deepEqual(asked.at(-1), ['verify', {email: 'alex@example.com', code: '407123', ask: 'a1'}]);
  assert.match(spot.textContent, /Signed-in devices/);
});
