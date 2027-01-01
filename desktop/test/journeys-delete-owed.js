// "Turn off and delete" that our servers did not finish, with the account's copy there (lib/hosted-search.js, lib/hosted-handlers.js, lib/store-consent.js, lib/store-run.js), pressed through the window's own calls. The site is a fake.
// Why (31 Dec 2026, second reading of #5549): the delete failed, and at the next copy round the jobs were sent again; and a copy agreed to meanwhile would have been wiped by the old delete.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerHostedHandlers} from '../lib/hosted-handlers.js';
import {WORDS_VERSION} from '../lib/store-consent.js';
import {pushStore} from '../lib/store-push.js';
import {createStoreRun} from '../lib/store-run.js';

const AT = '2026-12-31T10:00:00.000Z', settled = async () => { for (let n = 0; n < 40; n++) await new Promise(done => setImmediate(done)); };
function world(t) {
  process.env.JOBADABRA_SERVER_STORE = '1';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delete-owed-')), handles = new Map(), at = name => path.join(dir, name || '');
  t.after(() => { delete process.env.JOBADABRA_SERVER_STORE; fs.rmSync(dir, {recursive: true, force: true}); });
  t.mock.timers.enable({apis: ['setInterval']});
  const kept = {hostedSearch: {on: true, email: 'alex@example.com', hoursHeld: 24}, storeConsent: {yes: {version: WORDS_VERSION, at: AT}}, storeCopiedAt: AT};
  const storage = {dir, path: (...parts) => path.join(dir, ...parts), settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), secret: name => (name === 'ANTHROPIC_API_KEY' ? `JPF1.install-0002.${'a'.repeat(32)}` : ''), setSecret: () => {}, secretsPresent: () => ({}),
    readText: name => { try { return fs.readFileSync(at(name), 'utf8'); } catch { return ''; } }, writeText: (name, text) => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); }};
  const site = {down: true, agreedAt: AT, rows: 0, deletes: 0, answer: 'ok', gate: null, schedule: {state: 'on'}};
  const consent = () => ({ok: true, store: {open: true, version: WORDS_VERSION, agreed: !!site.agreedAt, agreedAt: site.agreedAt}});
  const answer = {
    // The consent goes first at our site; then its store is emptied, and that is what fails while `down`.
    'DELETE /api/hosted/data': async () => { site.deletes++; await site.gate; site.agreedAt = ''; return site.down ? [503, {ok: false, error: 'later'}] : [200, {ok: true, everything: true, receipt: 'r-1'}]; },
    'DELETE /api/store/consent': () => (site.down ? [503, {ok: false}] : [200, {ok: true}]),
    'GET /api/store/consent': () => [200, consent()],
    'PUT /api/store/consent': () => { site.agreedAt = AT; return [200, {ok: true, agreedAt: AT}]; },
    'POST /api/store/sync': body => { site.rows += body.ops.length; return [200, {ok: true, results: body.ops.map(op => ({opId: op.opId, status: site.answer, rev: 1, id: op.id}))}]; },
    'PUT /api/hosted/schedule': () => [200, {ok: true}], 'GET /api/hosted/schedule': () => [200, {ok: true, schedule: site.schedule}], 'PUT /api/hosted/config': () => [200, {ok: true}], 'GET /api/hosted/inbox': () => [200, {ok: true, matches: []}],
  };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const [status, body] = await answer[`${init.method || 'GET'} ${new URL(url).pathname}`]?.(init.body ? JSON.parse(init.body) : null) || [404, {}];
    return Response.json(body, {status});
  });
  const copy = createStoreRun(storage, {log: () => {}, parts: {readTables: async () => ({store: 's1', applications: [], matches: [{id: 'm1', url: 'https://jobs.example/1', url_key: 'jobs.example/1', title: 'Nurse'}]}), pushStore}});
  const start = () => registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => handles.set(name, run)}, powerMonitor: null, storage, toWindow: () => {}, storeRun: copy});
  start();
  return {kept, site, copy, restart: async () => { start(); await settled(); }, hours: async () => { t.mock.timers.tick(6 * 3600_000); await settled(); }, invoke: (name, ...args) => handles.get(name)({}, ...args)};
}

test('scenario: "Turn off and delete" fails: nothing more is sent, no new copy is offered, and the next start finishes the delete', async t => {
  const {kept, site, copy, restart, hours, invoke} = world(t);
  await copy.run();
  const sent = site.rows;
  assert.ok(sent > 0, 'the jobs were being copied');
  assert.equal((await invoke('hostedOff')).ok, false);
  await copy.run();
  assert.deepEqual([site.rows, copy.state().copiedAt, (await invoke('storeConsentHeld')).owed], [sent, null, true]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok, site.agreedAt], [false, false, ''], 'no new copy for the old delete to take');
  site.down = false;
  const asked = site.deletes;
  await hours();
  assert.equal(site.deletes, asked, 'not while the app runs: another computer may have agreed to a new copy since');
  await restart();
  assert.deepEqual([kept.hostedSearch.deleteOwed, kept.hostedSearch.on, (await invoke('storeConsentHeld'))], [false, false, {at: '', owed: false}]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok], [true, true], 'then a new copy may be kept');
  const deletes = site.deletes;
  await restart();
  assert.deepEqual([site.deletes, site.agreedAt], [deletes, AT], 'and nothing deletes that one');
});

test('scenario: Always on turned on again while a late delete is on its way: it waits for the delete, so what is sent then stays', async t => {
  const {kept, site, restart, invoke} = world(t);
  await invoke('hostedOff');
  site.down = false;
  let finish = null;
  site.gate = new Promise(done => { finish = done; });
  await restart();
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

// Server store's reading of #5549 (31 Dec 2026): "last copied" kept the old copy's time over a new one with nothing in it.
test('scenario: deleted, then agreed again: until the first round has ended the card says that nothing is copied yet', async t => {
  const {site, copy, invoke} = world(t);
  site.down = false;
  assert.equal(copy.state().copiedAt, AT);
  assert.equal((await invoke('storeConsentWithdraw')).ok, true);
  site.answer = 'busy';   // the first round does not end well
  assert.equal((await invoke('storeConsentGive')).ok, true);
  await copy.run();
  assert.deepEqual(copy.state(), {stopped: null, copiedAt: null});
  site.answer = 'ok';
  await copy.run();
  assert.ok(copy.state().copiedAt);
});

test('scenario: Always on was never on here: "Turn off" asks our servers nothing, so the copy and its yes stay', async t => {
  const {kept, site, copy, invoke} = world(t);
  Object.assign(kept.hostedSearch, {on: false});
  assert.equal((await invoke('hostedOff')).ok, true);
  assert.deepEqual([site.deletes, site.agreedAt, copy.state().copiedAt, (await invoke('storeConsentHeld')).owed], [0, AT, AT, false]);
});

// Where #5547 and #5549 meet: an import sets an owed delete aside until our site answers.
test('scenario: an import brings back a delete still owed: no copy is sent or offered until our site answered, then the delete is finished first', async t => {
  const {kept, site, copy, restart, invoke} = world(t);
  kept.hostedSearch = {on: false, deleteOwed: false, email: 'alex@example.com', ask: {owed: true}};
  await copy.run();
  assert.deepEqual([site.rows, await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok], [0, false, false]);
  site.down = false;
  site.schedule = null;   // our site: Always on does not run
  await restart();
  assert.deepEqual([site.deletes, kept.hostedSearch.ask, kept.hostedSearch.deleteOwed], [1, undefined, false]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok], [true, true], 'then a new copy may be kept');
});
