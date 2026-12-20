// Registered by journeys.test.js. A fill's ask to the app while the app restarts (an update quits it and opens the new version ~20 s later) waits for it and carries on; only an app that stays away is an error.
// Why (Sentry JOBADABRA-APP-40 and the owner's Telegram, 18 Dec 2026, 11:16 UTC, via coordinator 27): the 0.9.63→0.9.65 update quit the app at 11:16:06 and it was up at 11:16:26;
// a fill tried in that gap failed with "can't reach the Jobadabra app: is it open?", which went to Sentry and to Telegram as a fill error.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundBrowser} from '../lib/background-browser.js';
import {BUSY_MS, createBrowserHealth, HELD_MS, MISS_GAP_MS, createHeldWatch} from '../lib/browser-unanswered.js';
import {APP, APP_BACK, NO_APP, api} from '../../extension/flow.js';

async function withApp(answers, run) {
  const saved = {chrome: globalThis.chrome, fetch: globalThis.fetch, wait: {...APP_BACK}};
  const seen = [];
  globalThis.chrome = {storage: {local: {get: async () => ({}), set: async () => {}, remove: async () => {}}, session: {get: async () => ({}), set: async () => {}}}};
  globalThis.fetch = async url => {
    seen.push(String(url));
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next === 'down') throw new TypeError('Failed to fetch');
    if (next === 'timeout') throw new Error('the ask timed out');
    return new Response(JSON.stringify({ok: true}), {status: 200});
  };
  Object.assign(APP_BACK, {waitMs: 200, every: 10});
  try { return await run(seen); } finally { Object.assign(globalThis, {chrome: saved.chrome, fetch: saved.fetch}); Object.assign(APP_BACK, saved.wait); }
}

test('a fill ask while the app restarts waits for it, then carries on', async () => {
  await withApp(['down', 'down', 'up'], async seen => {
    const data = await api({workerUrl: APP, token: 't'}, '/extension/kit?url=x', {}, true, 7);
    assert.deepEqual(data, {ok: true});
    assert.ok(seen.length >= 3, 'asked again once the app answered');
  });
});

test('an app that stays away is still the error it was', async () => {
  await withApp(['down'], async () => {
    await assert.rejects(api({workerUrl: APP, token: 't'}, '/extension/kit?url=x', {}, true, 7), error => !error.status && /fetch|reach/i.test(error.message));
  });
  assert.match(NO_APP, /is it open/);
});

// Review of #4873: only a refused connection waits. An error while the app is up (a timeout, an abort) is never asked again: the ask may cost AI credit (/extension/review).
test('an error while the app is up is not asked again', async () => {
  await withApp(['timeout', 'up'], async seen => {
    await assert.rejects(api({workerUrl: APP, token: 't'}, '/extension/review', {method: 'POST'}, true, 7), /timed out/);
    assert.equal(seen.length, 1, 'asked once');
  });
  await withApp(['down', 'up'], async seen => {
    await assert.rejects(api({workerUrl: APP, token: 't'}, '/extension/review', {method: 'POST'}, true, 7), TypeError);   // refused, yet the app answers at once: it never went away
    assert.equal(seen.filter(url => url.endsWith('/extension/review')).length, 1, 'asked once');
  });
});

test('scenario: a refused wake cannot restart a busy browser and an idle held form is handed back', async () => {
  let at = 0, busy = true;
  const health = createBrowserHealth({wake: async () => false, restart: async () => false, held: () => false, busy: () => busy, now: () => at});
  const held = createHeldWatch({now: () => at, terminals: {list: () => [{id: 'job', background: {state: 'preflight'}}]},
    check: health.check, handOver: async () => true});
  await held.sweep();
  at += HELD_MS;
  assert.deepEqual(await held.sweep(), []);
  at += MISS_GAP_MS;
  assert.deepEqual(await held.sweep(), []);
  busy = false;
  at += BUSY_MS;
  assert.deepEqual(await held.sweep(), ['job']);
});

test('scenario: a restart clears only the hidden application profile’s saved tabs', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-browser-restart-'));
  t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  const storage = {path: name => path.join(home, name)};
  const sessions = storage.path(path.join('background-browser', 'profile', 'Default', 'Sessions'));
  const separate = storage.path(path.join('separate-profile', 'Default', 'Sessions'));
  const oldTab = 'Session_123', recentTabs = 'Tabs_123', extra = 'other-state';
  for (const dir of [sessions, separate]) {
    fs.mkdirSync(dir, {recursive: true});
    for (const name of [oldTab, recentTabs, extra]) fs.writeFileSync(path.join(dir, name), 'fixture');
  }
  const atSpawn = new Error('inspected the profile at browser spawn');
  const app = () => createBackgroundBrowser(storage, {find: () => '/unused', spawn() {
    assert.deepEqual(fs.readdirSync(sessions), [extra]);
    assert.deepEqual(fs.readdirSync(separate).sort(), [oldTab, recentTabs, extra].sort());
    throw atSpawn;
  }});
  const start = {port: 43210, token: 'fictional-token'};
  await assert.rejects(app().start(start), error => error === atSpawn);

  fs.rmSync(sessions, {recursive: true});
  fs.symlinkSync(separate, sessions, 'junction');
  await assert.rejects(app().start(start), /unexpected directory/);
  assert.deepEqual(fs.readdirSync(separate).sort(), [oldTab, recentTabs, extra].sort());
});
