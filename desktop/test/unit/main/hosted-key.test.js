// Always on gets this install's free key by itself (owner, 13 Dec 2026: "the app should help the user to do that easily … call to action right away"): lib/hosted-search.js ensureKey and turnOn,
// and the window's hostedKey / hostedState answers (lib/hosted-handlers.js). The person's own AI choice never changes. No real site: the fetcher is the test's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, test} from 'node:test';
import {TRIAL_KEY} from '../../../lib/ai-free.js';
import {registerHostedHandlers} from '../../../lib/hosted-handlers.js';
import {canGetKey, canRun, ensureKey, state, turnOn} from '../../../lib/hosted-search.js';
import {setSiteOff} from '../../../lib/recipes.js';

const OWN = 'sk-ant-fictional-own';
const realFetch = globalThis.fetch;
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-hosted-key-'));
fs.writeFileSync(path.join(folder, 'profile.md'), 'A nurse in Geneva');   // an empty profile is never sent
afterEach(() => { setSiteOff(''); globalThis.fetch = realFetch; });

function store(settings = {}, secrets = {ANTHROPIC_API_KEY: OWN}) {
  const mine = {aiEngine: 'api', poolInstallId: 'install-0001', ...settings};
  return {mine, secrets, settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => secrets[name] || '', setSecret: (name, value) => { secrets[name] = value; },
    path: name => path.join(folder, name), readText: () => '', secretsPresent: () => ({})};
}
/** A stand-in site: `token` is its answer to the key request (a status, or an error to throw), everything else is accepted. */
function site(token = 200) {
  const calls = [];
  return {calls, fetcher: async (url, init = {}) => {
    const route = new URL(url).pathname;
    calls.push(`${init.method || 'GET'} ${route}`);
    if (route !== '/api/install-token') return Response.json({ok: true});
    if (token instanceof Error) throw token;
    return token === 200 ? Response.json({token: 'tok'}) : Response.json({error: 'refused'}, {status: token});
  }};
}

test('no key: the free key is fetched, Always on can run, and the person\'s AI choice is untouched', async () => {
  const st = store(), s = site();
  assert.deepEqual([canRun(st), canGetKey(st)], [false, true]);
  assert.deepEqual(await ensureKey(st, {fetcher: s.fetcher}), {ok: true});
  assert.deepEqual([canRun(st), canGetKey(st)], [true, false]);
  assert.match(st.secrets[TRIAL_KEY], /^JPF1\..+\.tok$/);
  assert.equal(st.secrets.ANTHROPIC_API_KEY, OWN, 'their own key stays in its slot');
  assert.deepEqual([st.mine.aiEngine, st.mine.aiFree], ['api', undefined]);
  await ensureKey(st, {fetcher: s.fetcher});
  assert.deepEqual(s.calls, ['POST /api/install-token'], 'asked once');
});

test('the fetch fails: a plain reason, no key kept, and a second try can work', async () => {
  const st = store();
  const failed = await ensureKey(st, {fetcher: site(new Error('offline')).fetcher});
  assert.equal(failed.ok, false);
  assert.match(failed.error, /Check your connection/);
  assert.deepEqual([canRun(st), canGetKey(st)], [false, true]);
  assert.equal((await ensureKey(st, {fetcher: site().fetcher})).ok, true);
});

test('the site\'s daily limit (429) is not blamed on the connection: it says tomorrow', async () => {
  const st = store(), s = site(429);
  assert.match((await ensureKey(st, {fetcher: s.fetcher})).error, /tomorrow/);
  assert.match((await ensureKey(st, {fetcher: s.fetcher})).error, /tomorrow/);
  assert.equal(s.calls.length, 1, 'not asked again the same day');
});

test('a switched-off site gets no offer and is never asked', async () => {
  setSiteOff('a test run');
  const st = store(), s = site();
  assert.deepEqual([canRun(st), canGetKey(st)], [false, false]);
  assert.equal((await ensureKey(st, {fetcher: s.fetcher})).ok, false);
  assert.deepEqual(s.calls, []);
});

test('turning on from any place gets the key first; a failed key leaves Always on off', async () => {
  const st = store(), s = site();
  assert.equal((await turnOn(st, {email: 'alex@example.com'}, {fetcher: s.fetcher})).ok, true);
  assert.deepEqual(s.calls, ['POST /api/install-token', 'PUT /api/hosted/schedule', 'PUT /api/hosted/config']);
  assert.equal(state(st).on, true);
  const other = store(), down = site(503);
  assert.match((await turnOn(other, {email: 'alex@example.com'}, {fetcher: down.fetcher})).error, /Check your connection/);
  assert.equal(state(other).on, false);
  assert.deepEqual(down.calls, ['POST /api/install-token'], 'nothing of the person is sent without the key');
});

test('the window: hostedState says the key can be fetched, hostedKey fetches it and says whether our servers are open', async () => {
  const st = store(), handlers = {}, s = site();
  globalThis.fetch = s.fetcher;
  registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => { handlers[name] = run; }}, powerMonitor: null, storage: st, toWindow: () => {}});
  const before = await handlers.hostedState();
  assert.deepEqual([before.canRun, before.canGetKey], [false, true]);
  assert.deepEqual(await handlers.hostedKey(), {ok: true, open: true});
  const after = await handlers.hostedState();
  assert.deepEqual([after.canRun, after.canGetKey], [true, false]);
});

test('the window: another computer of the account has Always on, so the press asks before anything is sent; only "Replace it" goes on', async () => {
  const st = store(), handlers = {}, writes = [];
  st.saveSettings({hostedSearch: {on: false}});
  globalThis.fetch = async (url, init = {}) => {
    const {pathname} = new URL(url), method = init.method || 'GET';
    if (pathname === '/api/install-token') return Response.json({token: 'tok', ok: true});
    if (method !== 'GET' && pathname.startsWith('/api/hosted/')) writes.push(`${method} ${pathname}`);
    return pathname === '/api/hosted/schedule' && method === 'GET' ? Response.json({ok: true, schedule: {state: 'on'}}) : Response.json({ok: true});
  };
  registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => { handlers[name] = run; }}, powerMonitor: null, storage: st, toWindow: () => {}});
  assert.deepEqual(await handlers.hostedOn(null, {email: 'alex@example.com'}), {ok: false, stored: true, restore: true});
  assert.deepEqual([writes, state(st).on], [[], false]);
  st.saveSettings({alwaysOnGmail: {on: false}});   // a switch set to off is told at once too; no Keychain item is read under a test
  assert.equal((await handlers.hostedOn(null, {email: 'alex@example.com', replace: true})).stored, undefined);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(writes.includes('DELETE /api/hosted/gmail'), 'Gmail is handed over (or taken back) at once, not at the next hourly sync');
});

test('the window: when the site does not say whether a copy is there, nothing is sent and the press says why', async () => {
  const st = store(), handlers = {}, writes = [];
  globalThis.fetch = async (url, init = {}) => {
    const {pathname} = new URL(url);
    if (pathname === '/api/install-token') return Response.json({token: 'tok', ok: true});
    if (init.method && init.method !== 'GET' && pathname.startsWith('/api/hosted/')) writes.push(pathname);
    return pathname === '/api/hosted/schedule' && !writes.length ? Response.json({}, {status: 503}) : Response.json({ok: true});
  };
  registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => { handlers[name] = run; }}, powerMonitor: null, storage: st, toWindow: () => {}});
  const said = await handlers.hostedOn(null, {email: 'alex@example.com'});
  assert.equal(said.ok, false);
  assert.match(said.error, /Check your connection/);
  assert.deepEqual([writes, state(st).on], [[], false]);
});
