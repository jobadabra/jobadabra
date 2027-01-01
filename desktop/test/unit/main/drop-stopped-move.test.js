// A move stopped while copying never blocks Turn off or a delete: the half copy on our site is dropped first, and everything stays on this computer. Guard: data — without it the person cannot stop our servers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, test} from 'node:test';
import {registerHostedHandlers} from '../../../lib/hosted-handlers.js';
const TOKEN = 'JOBADABRA_DEVICE_TOKEN', ACCOUNT = 'JOBADABRA_DEVICE_ACCOUNT';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-half-move-'));
fs.writeFileSync(path.join(folder, 'profile.md'), 'A nurse in Geneva');
const HALF = {id: 'move-1', account: 'acc-1', to: 'server', state: 'copying'};

function computer() {
  const mine = {aiEngine: 'api', poolInstallId: 'install-0001', store: 'notion', serverMove: HALF, hostedSearch: {on: true}};
  const secrets = {ANTHROPIC_API_KEY: 'sk-ant-fictional-own', [TOKEN]: 'JPD1.device.made-up', [ACCOUNT]: 'acc-1'}, handlers = {};
  const storage = {settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => secrets[name] || '', setSecret: (name, value) => { secrets[name] = value; },
    path: name => path.join(folder, name), readText: () => '', secretsPresent: () => ({}), dir: folder};
  registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => { handlers[name] = run; }}, powerMonitor: null, storage, toWindow: () => {}});
  return {mine, handlers};
}
/** Our site with the half copy: it empties nothing until that is dropped, as the live one does. */
function site({offline = false} = {}) {
  const held = {state: 'moving', asked: []};
  held.fetch = async (url, init = {}) => {
    const route = new URL(url).pathname, method = init.method || 'GET';
    if (route === '/api/store/move') {
      if (offline) throw new Error('offline');
      held.asked.push(`move ${JSON.parse(init.body).do}`);
      if (JSON.parse(init.body).do === 'drop') held.state = 'mac';
      return Response.json({ok: true, state: held.state});
    }
    if (method === 'DELETE') { held.asked.push(`DELETE ${route}`); return held.state === 'mac' ? Response.json({ok: true}) : Response.json({ok: false, error: 'A move of your data is not finished'}, {status: 409}); }
    return Response.json({ok: true, schedule: null, items: []});
  };
  return held;
}

for (const press of ['hostedOff', 'hostedDelete', 'storeConsentWithdraw']) {
  test(`${press} after a stopped move: the half copy is dropped first, and this computer keeps everything`, async () => {
    const ours = site();
    globalThis.fetch = ours.fetch;
    const {mine, handlers} = computer();
    const done = await handlers[press]();
    assert.equal(ours.state, 'mac', JSON.stringify(done));
    assert.equal(ours.asked[0], 'move drop', 'before anything is deleted');
    assert.equal(done.keptThere, undefined);
    assert.deepEqual([mine.store, mine.serverMove], ['notion', undefined]);
  });
}

test('offline, nothing is dropped or deleted and the move is still to finish', async () => {
  const ours = site({offline: true});
  globalThis.fetch = ours.fetch;
  const {mine, handlers} = computer();
  assert.deepEqual(await handlers.hostedDelete(), {ok: false, stored: true, keptThere: 'moving'});
  assert.deepEqual([ours.asked, mine.serverMove, mine.hostedSearch.on], [[], HALF, true]);
});

test('offline, taking the yes back still counts here at once and stays owed', async () => {
  globalThis.fetch = site({offline: true}).fetch;
  const {mine, handlers} = computer();
  assert.equal((await handlers.storeConsentWithdraw()).ok, false);
  assert.ok(mine.storeConsent.owed, JSON.stringify(mine.storeConsent));
});

test('Start moving pressed while the half copy is being dropped waits for the drop, then moves', async () => {
  const {oneAtATime} = await import('../../../lib/home-move.js');
  let let_go;
  const drop = oneAtATime(() => new Promise(done => { let_go = done; }), 'drop');
  const move = oneAtATime(async () => ({ok: true}));
  let_go();
  assert.deepEqual([await drop, await move], [undefined, {ok: true}]);
  const one = oneAtATime(async () => 'first'), two = oneAtATime(async () => 'second');
  assert.deepEqual([await one, await two], ['first', 'first'], 'a second press of a move still waits for the first');
});
