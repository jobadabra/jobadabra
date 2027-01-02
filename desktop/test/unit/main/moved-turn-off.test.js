// "Turn off" on a moved account stops what runs by itself and deletes nothing: the data on our servers is the only copy (owner, 2 Jan 2027). Guard: data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, test} from 'node:test';
import {pushSchedule, turnOn} from '../../../lib/hosted-search.js';
import {registerHostedHandlers} from '../../../lib/hosted-handlers.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-moved-off-'));

function computer(powerMonitor = null) {
  const mine = {aiEngine: 'api', poolInstallId: 'install-0001', store: 'server', serverMove: {id: 'm', account: 'acc-1', to: 'server', state: 'done'}, hostedSearch: {on: true, hoursHeld: 8, deleteOwed: true}, cloudConsent: {at: 1}};
  const secrets = {ANTHROPIC_API_KEY: 'JPF1.install-0001.made-up', JOBADABRA_DEVICE_TOKEN: 'JPD1.device.made-up', JOBADABRA_DEVICE_ACCOUNT: 'acc-1'}, handlers = {};
  const storage = {settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => secrets[name] || '', setSecret: () => {}, path: name => path.join(folder, name), readText: () => '', secretsPresent: () => ({}), dir: folder};
  registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => { handlers[name] = run; }}, powerMonitor, storage, toWindow: () => {}});
  handlers.storage = storage;
  return {mine, handlers};
}
function site({offline = false, answer = null} = {}) {
  const asked = [];
  return {asked, fetch: async (url, init = {}) => {
    if (offline) throw new Error('offline');
    const route = new URL(url).pathname, method = init.method || 'GET';
    if (method !== 'GET') asked.push(`${method} ${route}${route.endsWith('schedule') ? ` ${init.body}` : ''}`);
    if (answer && route.endsWith('schedule') && method === 'PUT') return Response.json(answer.body, {status: answer.status || 200});
    return Response.json({ok: true, schedule: null, items: [], ...(route.endsWith('schedule') && method === 'PUT' && {state: 'off'})});
  }};
}

test('the runs and the Gmail hand-off stop, nothing is deleted, and the yes stays for turning it on again', async () => {
  const ours = site();
  globalThis.fetch = ours.fetch;
  const {mine, handlers} = computer();
  assert.deepEqual(await handlers.hostedOff(), {ok: true, stays: true});
  assert.deepEqual(ours.asked.filter(each => /hosted\/(data|gmail|schedule)/.test(each)), ['PUT /api/hosted/schedule {"on":false}', 'DELETE /api/hosted/gmail']);
  assert.deepEqual([mine.hostedSearch.on, mine.hostedSearch.deleteOwed, mine.store, mine.cloudConsent], [false, false, 'server', {at: 1}]);
});

test('offline it stays on, to be pressed again; Delete server data is still refused', async () => {
  globalThis.fetch = site({offline: true}).fetch;
  const {mine, handlers} = computer();
  assert.equal((await handlers.hostedOff()).ok, false);
  assert.equal(mine.hostedSearch.on, true);
  assert.equal((await handlers.hostedDelete()).keptThere, 'moved');
});

test('our site did not finish: not said off, owed, and the hours are not sent over it', async () => {
  const ours = site({answer: {status: 503, body: {ok: false, code: 'later', error: 'Not saved yet. It is tried again.'}}});
  globalThis.fetch = ours.fetch;
  const {mine, handlers} = computer();
  assert.deepEqual(await handlers.hostedOff(), {ok: false});
  assert.deepEqual([mine.hostedSearch.on, mine.hostedSearch.offOwed], [true, true]);
  assert.deepEqual(await pushSchedule(handlers.storage), {ok: true, skipped: true});
});

test('turned off on another computer: the hours update is answered "off" and this one shows it; only a press sends turnOn', async () => {
  const ours = site({answer: {body: {ok: true, state: 'off', freqHours: 8, nextRunAt: null}}});
  globalThis.fetch = ours.fetch;
  const {mine, handlers} = computer();
  mine.hostedSearch.hoursHeld = 0;
  await pushSchedule(handlers.storage);
  assert.equal(mine.hostedSearch.on, false);
  assert.ok(!ours.asked.some(each => each.includes('turnOn')));
  await turnOn(handlers.storage, {email: 'alex@example.com'});
  assert.ok(ours.asked.some(each => each.includes('"turnOn":true')));
});

test('a computer that learns of the move from the refusal turns the runs off, and deletes nothing', async () => {
  const asked = [];
  globalThis.fetch = async (url, init = {}) => {
    const route = new URL(url).pathname, method = init.method || 'GET';
    if (method !== 'GET') asked.push(`${method} ${route}`);
    if (route === '/api/hosted/data') return Response.json({ok: false, error: 'Your data is kept on our servers.'}, {status: 409});
    return Response.json({ok: true, schedule: null, items: [], ...(route === '/api/hosted/schedule' && method === 'PUT' && {state: 'off'})});
  };
  const {mine, handlers} = computer();
  Object.assign(mine, {store: 'notion', serverMove: undefined, hostedSearch: {on: true}});
  assert.deepEqual(await handlers.hostedOff(), {ok: true, stays: true});
  assert.ok(asked.includes('PUT /api/hosted/schedule'));
  assert.deepEqual([mine.hostedSearch.on, !!mine.hostedSearch.deleteOwed], [false, false]);
});

test('a Turn off our site did not take is asked again when the Mac wakes', async () => {
  globalThis.fetch = site({answer: {status: 503, body: {ok: false, code: 'later'}}}).fetch;
  let wake;
  const {mine, handlers} = computer({on: (name, run) => { if (name === 'resume') wake = run; }});
  await handlers.hostedOff();
  globalThis.fetch = site().fetch;
  wake();
  for (let turn = 0; turn < 100 && mine.hostedSearch.offOwed; turn++) await new Promise(done => setTimeout(done, 10));
  assert.deepEqual([mine.hostedSearch.on, !!mine.hostedSearch.offOwed], [false, false]);
});

test('a changed notification address does not turn a moved account back on', async () => {
  const ours = site({answer: {body: {ok: true, state: 'off'}}});
  globalThis.fetch = ours.fetch;
  const {mine, handlers} = computer();
  await turnOn(handlers.storage, {email: 'new@example.com'}, {follow: true});
  assert.ok(!ours.asked.some(each => each.includes('turnOn')));
  assert.equal(mine.hostedSearch.on, false);
});
