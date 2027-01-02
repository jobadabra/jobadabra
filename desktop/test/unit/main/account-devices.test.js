// Guard: privacy — signing this computer out asks first and does nothing on Cancel; another device is signed out by its own id only (lib/account-devices-handlers.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {ADOPT} from '../../../lib/adopt-moved.js';
import {registerAccountDevices} from '../../../lib/account-devices-handlers.js';

const DEVICES = [{id: 'here', this: true}, {id: 'there', this: false}];
function setup({response = 0, DEMO = false, half = false} = {}) {
  const handlers = {}, did = [], asked = [];
  const account = {token: 'DT1.here.secret', listed: {ok: true, devices: DEVICES}, offered: true, answer: {ok: true, ask: 'q', minutes: 10}};
  const calls = {signedIn: () => ({token: account.token}), list: async () => account.listed, offered: async () => account.offered,
    start: async () => account.answer, verify: async () => account.answer,
    signOut: async () => (did.push('signOut'), {ok: true, told: true}), remove: async (_, id) => (did.push(`remove ${id}`), {ok: true})};
  const storage = {setSecret: (name, value) => { did.push(`secret ${name} ${value}`); account.token = value; }};
  registerAccountDevices({DEMO, dialog: {showMessageBox: async (...args) => (asked.push(args.at(-1)), {response})}, getWindow: () => null, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage, calls,
    drop: async () => { did.push('drop'); }, dropHalf: async () => { if (half) did.push(`half move dropped, signed in: ${!!account.token}`); }});
  return {calls, sign: id => handlers.accountDeviceSignOut(null, id), list: () => handlers.accountDevices(), signIn: step => handlers.accountSignIn(null, step, {email: 'a@b.c'}), account, did, asked};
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
  assert.deepEqual(await one.sign('there'), {ok: true});
  assert.equal((await one.sign('nobody')).ok, false);
  assert.deepEqual(await one.sign('here'), {ok: true, self: true});
  assert.deepEqual([one.did, one.asked.length], [['remove there', 'drop', 'signOut', 'secret JOBADABRA_DEVICE_TOKEN '], 1]);
});

test('signed out from elsewhere: the copy goes, then the token; a busy site changes nothing', async () => {
  const one = setup();
  one.account.listed = {ok: false, status: 503, error: 'later'};
  assert.deepEqual(await one.list(), {signedIn: true, ok: false, devices: []});
  assert.equal(one.did.length, 0);
  one.account.listed = {ok: false, status: 401, error: 'signed out'};
  assert.deepEqual(await one.list(), {signedIn: false, offered: true});
  assert.deepEqual(one.did, ['drop', 'secret JOBADABRA_DEVICE_TOKEN ']);
});

test('an allowed iPhone is listed by its name; one with no day, or a site that sends no list, gives no row', async () => {
  const one = setup();
  one.account.listed = {ok: true, devices: [], phones: [{model: 'iPhone18,2', allowed: '2027-01-03T12:00:00Z'}, {model: 'iPhone17,3'}, {model: 'iPhone17,3', allowed: 'soon'}, null]};
  assert.deepEqual((await one.list()).phones, [{name: 'iPhone 17 Pro Max', allowed: '2027-01-03T12:00:00Z'}]);
  for (const phones of [undefined, 'iPhone']) { one.account.listed = {ok: true, devices: [], phones}; assert.deepEqual((await one.list()).phones, []); }
});

test('a refused code and a full account are said in the app\'s words', async () => {
  const one = setup();
  one.account.answer = {ok: false, status: 409, error: 'devices', devices: [{name: 'Demo phone', id: 'x'}]};
  const got = await one.signIn('verify');
  assert.match(got.message, /^10 devices are already signed in/);
  assert.deepEqual(got.devices.map(each => each.name), ['Demo phone']);
  one.account.answer = {ok: false, status: 503, error: 'later'};
  assert.match((await one.signIn('start')).message, /Couldn't reach our servers/);
});

test('demo mode lists made-up devices and signs nothing out', async () => {
  const one = setup({DEMO: true});
  assert.equal((await one.list()).devices.length, 3);
  await one.sign('demo-2');
  assert.equal(one.did.length, 0);
});

test('this computer is signed out offline, without the list, also when telling the site throws', async () => {
  const one = setup();
  one.account.listed = {ok: false, status: 0, error: ''};
  one.calls.signOut = async () => { throw new Error('offline'); };
  const got = await one.sign('here');
  assert.deepEqual([got.ok, got.self], [true, true]);
  assert.match(got.message, /couldn't tell our servers/);
  assert.deepEqual(one.did, ['drop', 'secret JOBADABRA_DEVICE_TOKEN ']);
  assert.equal(one.account.token, '');
});

// The real lib/store/device.js, with only the network made up: a stub hid that the handlers asked without this computer's storage.
test('a computer that is not signed in is offered sign-in when the site says so to this install', async t => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-devices-')), {encrypt: value => value, decrypt: value => value});
  const asked = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async url => {
    asked.push(new URL(url).pathname);
    const token = url.endsWith('/api/install-token');
    return {ok: token, status: token ? 200 : 401, json: async () => (token ? {token: 'made-up'} : {ok: false, error: 'signed out', offered: true})};
  };
  const handlers = {};
  registerAccountDevices({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage});
  assert.deepEqual(await handlers.accountDevices(), {signedIn: false, offered: true});
  assert.deepEqual(asked, ['/api/install-token', '/api/device']);
});

test('signing this computer out drops a half move first, while still signed in', async () => {
  const one = setup({half: true});
  await one.sign('here');
  assert.deepEqual(one.did.slice(0, 3), ['half move dropped, signed in: true', 'drop', 'signOut']);
});

test('with new computers switched on, another device is asked about too, and Cancel keeps it', async () => {
  ADOPT.on = true;
  try {
    const one = setup({response: 1});
    assert.deepEqual(await one.sign('there'), {ok: false, cancelled: true});
    assert.equal(one.did.length, 0);
    assert.match(one.asked[0].detail, /Forms it queued on our servers are stopped/);
  } finally { ADOPT.on = false; }
});
