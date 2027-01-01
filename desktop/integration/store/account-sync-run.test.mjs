// Guard: data — what a moved account's app runs by itself works as shipped: the window's handlers with none of their parts swapped, the real engine and store, and a fake site on this computer.
// Why (2 Jan 2027): "Move back" threw on press while every test passed, each one handing in a stand-in for its first step.
// It never reaches the network: the app's requests to any other address fail the test, and the engine's go to the fake (https has a dead proxy).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';

const seen = {ops: [], files: [], paths: [], elsewhere: []};
const refuse = new Set(['fill_switches']);   // the account will not take this row: it must be listed, and Try again and OK must reach the engine
let site, storage, handlers, rev = 0;

function answer(request, body) {
  if (request.url === '/api/store/sync') {
    const {ops} = JSON.parse(body);
    seen.ops.push(...ops);
    return {ok: true, store: 's1', rev, more: false, changes: [],
      results: ops.map(op => (refuse.has(op.id) ? {opId: op.opId, status: 'refused', why: 'sent'} : {opId: op.opId, status: 'ok', id: op.id, rev: ++rev}))};
  }
  if (request.url === '/api/store/file') { seen.files.push(body.toString('latin1')); return {ok: true}; }
  if (request.url === '/api/install-token') return {ok: true, token: 'made-up'};
  if (request.url === '/api/device') return {ok: true, devices: [{id: 'made-up', kind: 'mac', name: 'Made up', this: true}]};
  return {ok: false};
}

const until = async (done, what) => {
  for (const end = Date.now() + 90_000; !await done();) {
    assert.ok(Date.now() < end, `not in 90 s: ${what}\nsite saw ${JSON.stringify(seen.paths)}`);
    await new Promise(next => setTimeout(next, 200));
  }
};

before(async () => {
  site = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      seen.paths.push(request.url);
      response.writeHead(200, {'content-type': 'application/json'});
      response.end(JSON.stringify(answer(request, Buffer.concat(chunks))));
    });
  });
  await new Promise(done => site.listen(0, '127.0.0.1', done));
  const at = `http://127.0.0.1:${site.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-account-run-'));
  Object.assign(process.env, {JOBADABRA_SITE: at, HOME: dir, HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost'});   // set before the app's modules read them
  const real = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    if (String(url).startsWith(at)) return real(url, options);
    seen.elsewhere.push(String(url));
    return Promise.reject(new Error('no network in this test'));
  };
  const {createStorage} = await import('../../lib/storage.js');
  const {ensureConfig} = await import('../../lib/pipeline-env.js');
  const {registerAccountDevices} = await import('../../lib/account-devices-handlers.js');
  storage = createStorage(dir, {encrypt: value => value, decrypt: value => value});
  storage.saveSettings({store: 'server', setupDone: true, storeConsent: {yes: {version: 4, at: '2027-01-01T10:00:00Z', account: 'acc_made_up'}, owed: 0}});
  storage.setSecret('JOBADABRA_DEVICE_TOKEN', 'DT1.made-up.token');
  storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_made_up');
  ensureConfig(storage);
  fs.writeFileSync(storage.path('cv.pdf'), '%PDF-1.4 a made-up CV');
  handlers = {};
  registerAccountDevices({DEMO: false, dialog: {showMessageBox: async () => ({response: 0})}, getWindow: () => null, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage});
});

after(() => { site?.closeAllConnections(); site?.close(); });

test('what was made here goes up by itself after the app starts: the settings rows and the CV', async () => {
  await until(() => seen.files.some(body => body.includes('a made-up CV')), 'the CV at the site');
  assert.ok(seen.ops.some(op => op.table === 'settings' && op.id === 'fill_switches'), 'the settings rows were sent');
});

test('a refused change is listed, and Try again and OK reach the engine', async () => {
  const listed = async () => (await handlers.accountRefused()).find(row => row.why === 'sent');
  await until(listed, 'the refused row in the list');
  assert.deepEqual(await handlers.accountRefusedAct(null, (await listed()).id, 'retry'), {ok: true});
  await until(listed, 'the row refused again');
  assert.deepEqual(await handlers.accountRefusedAct(null, (await listed()).id, 'ok'), {ok: true});
  assert.equal(await listed(), undefined);
});

test('the devices list carries what still waits, as the engine says it', async () => {
  const got = await handlers.accountDevices();
  assert.equal(got.signedIn, true);
  assert.equal(typeof got.sync?.waiting, 'number');
});

test('nothing went anywhere but the fake site', () => assert.deepEqual(seen.elsewhere, []));
