// "Turn off and delete" that our servers did not finish, with the account's copy there (lib/hosted-search.js, lib/hosted-handlers.js, lib/store-consent.js, lib/store-run.js), pressed through the window's own calls. The site is a fake.
// Why (31 Dec 2026, second reading of #5549): the delete failed, and a quarter of an hour later the jobs were sent again; and a copy agreed to meanwhile would have been wiped by the old delete.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {OWED_EVERY_MS, registerHostedHandlers} from '../lib/hosted-handlers.js';
import {WORDS_VERSION} from '../lib/store-consent.js';
import {pushStore} from '../lib/store-push.js';
import {createStoreRun} from '../lib/store-run.js';

const AT = '2026-12-31T10:00:00.000Z', settled = async () => { for (let n = 0; n < 40; n++) await new Promise(done => setImmediate(done)); };
function world(t, on = true) {
  if (on) process.env.JOBADABRA_SERVER_STORE = '1';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delete-owed-')), handles = new Map(), at = name => path.join(dir, name || '');
  t.after(() => { delete process.env.JOBADABRA_SERVER_STORE; fs.rmSync(dir, {recursive: true, force: true}); });
  t.mock.timers.enable({apis: ['setInterval']});
  const kept = {hostedSearch: {on: true, email: 'alex@example.com', hoursHeld: 24}, storeConsent: {yes: {version: WORDS_VERSION, at: AT}}, storeCopiedAt: AT};
  const storage = {dir, path: (...parts) => path.join(dir, ...parts), settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), secret: name => (name === 'ANTHROPIC_API_KEY' ? `JPF1.install-0002.${'a'.repeat(32)}` : ''), setSecret: () => {}, secretsPresent: () => ({}),
    readText: name => { try { return fs.readFileSync(at(name), 'utf8'); } catch { return ''; } }, writeText: (name, text) => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); }};
  const site = {down: true, agreedAt: AT, rows: 0, deletes: 0, answer: 'ok', gate: null};
  const consent = () => ({ok: true, store: {open: true, version: WORDS_VERSION, agreed: !!site.agreedAt, agreedAt: site.agreedAt}});
  const answer = {
    // The consent goes first at our site; then its store is emptied, and that is what fails while `down`.
    'DELETE /api/hosted/data': async () => { site.deletes++; await site.gate; site.agreedAt = ''; return site.down ? [503, {ok: false, error: 'later'}] : [200, {ok: true, everything: true, receipt: 'r-1'}]; },
    'DELETE /api/store/consent': () => (site.down ? [503, {ok: false}] : [200, {ok: true}]),
    'GET /api/store/consent': () => [200, consent()],
    'PUT /api/store/consent': () => { site.agreedAt = AT; return [200, {ok: true, agreedAt: AT}]; },
    'POST /api/store/sync': body => { site.rows += body.ops.length; return [200, {ok: true, results: body.ops.map(op => ({opId: op.opId, status: site.answer, rev: 1, id: op.id}))}]; },
    'PUT /api/hosted/schedule': () => [200, {ok: true}], 'GET /api/hosted/schedule': () => [200, {ok: true, schedule: {state: 'on'}}], 'PUT /api/hosted/config': () => [200, {ok: true}], 'GET /api/hosted/inbox': () => [200, {ok: true, matches: []}],
  };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const [status, body] = await answer[`${init.method || 'GET'} ${new URL(url).pathname}`]?.(init.body ? JSON.parse(init.body) : null) || [404, {}];
    return Response.json(body, {status});
  });
  const copy = createStoreRun(storage, {log: () => {}, parts: {readTables: async () => ({store: 's1', applications: [], matches: [{id: 'm1', url: 'https://jobs.example/1', url_key: 'jobs.example/1', title: 'Nurse'}]}), pushStore}});
  registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => handles.set(name, run)}, powerMonitor: null, storage, toWindow: () => {}, storeRun: copy});
  return {kept, site, copy, tick: async () => { t.mock.timers.tick(OWED_EVERY_MS); await settled(); }, invoke: (name, ...args) => handles.get(name)({}, ...args)};
}

test('scenario: "Turn off and delete" fails: nothing more is sent, no new copy is offered, and the running app finishes the delete', async t => {
  const {kept, site, copy, tick, invoke} = world(t);
  await copy.run();
  const sent = site.rows;
  assert.ok(sent > 0, 'the jobs were being copied');
  assert.equal((await invoke('hostedOff')).ok, false);
  await copy.run();
  assert.deepEqual([site.rows, copy.state().copiedAt, (await invoke('storeConsentHeld')).owed], [sent, null, true]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok, site.agreedAt], [false, false, ''], 'no new copy for the old delete to take');
  site.down = false;
  await tick();
  assert.deepEqual([kept.hostedSearch.deleteOwed, kept.hostedSearch.on, (await invoke('storeConsentHeld'))], [false, false, {at: '', owed: false}]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok], [true, true], 'then a new copy may be kept');
  const deletes = site.deletes;
  await tick();
  assert.deepEqual([site.deletes, site.agreedAt], [deletes, AT], 'and nothing deletes that one');
});

test('scenario: Always on turned on again while a late delete is on its way: it waits for the delete, so what is sent then stays', async t => {
  const {kept, site, tick, invoke} = world(t);
  await invoke('hostedOff');
  site.down = false;
  let finish = null;
  site.gate = new Promise(done => { finish = done; });
  await tick();
  const on = invoke('hostedOn', {email: 'alex@example.com', replace: true});
  await settled();
  finish();
  assert.equal((await on).ok, true);
  await settled();   // whatever the delete still does
  assert.deepEqual([site.deletes, kept.hostedSearch.deleteOwed, kept.hostedSearch.on], [2, false, true], 'the delete did not switch it off afterwards');
});

test('scenario: our servers answer "busy" for the rows: the last-copied time stays as it was', async t => {
  const {site, copy} = world(t);
  site.answer = 'busy';
  await copy.run();
  assert.deepEqual([site.rows > 0, copy.state().copiedAt], [true, AT]);
});

test('scenario: with the server store off, a failed delete is tried again only at the next start, as today', async t => {
  const {site, tick, invoke} = world(t, false);
  await invoke('hostedOff');
  await tick();
  assert.equal(site.deletes, 1);
});

test('scenario: Always on was never on here: "Turn off" asks our servers nothing, so the copy and its yes stay', async t => {
  const {kept, site, copy, invoke} = world(t);
  Object.assign(kept.hostedSearch, {on: false});
  assert.equal((await invoke('hostedOff')).ok, true);
  assert.deepEqual([site.deletes, site.agreedAt, copy.state().copiedAt, (await invoke('storeConsentHeld')).owed], [0, AT, AT, false]);
});
