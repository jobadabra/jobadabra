// A Chrome Web Store copy asks Chrome for its update when the app expects a newer version, and loads it only between fills (extension/store-update.js, extension/tab-report.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {ASK_EVERY_MS, askNow, standingOf, storeCopy} from '../../../../extension/store-update.js';
import {newer} from '../../../scripts/extension-stamp.mjs';

const STORE = {version: '0.9.700', update_url: 'https://clients2.google.com/service/update2/crx'};
const UNPACKED = {version: '0.9.700'};

// The worker's report on a stand-in Chrome and app: no live app, no browser, no store.
async function worker(t, {manifest, latest, local = {}, check = async () => ({status: 'no_update'})}) {
  const seen = {reloads: 0, checks: 0}, events = {addListener() {}}, fillsNow = new Set();
  let updateAvailable = null;
  const kept = {workerUrl: 'http://127.0.0.1:48993', token: 'fixture', browserId: 'fixture-browser', ...local};
  const before = globalThis.chrome;
  globalThis.chrome = {
    runtime: {getManifest: () => manifest, onMessage: events, onStartup: events, reload: () => { seen.reloads++; },
      requestUpdateCheck: async () => { seen.checks++; return check(); }, onUpdateAvailable: {addListener: fn => { updateAvailable = fn; }}},
    storage: {local: {get: async keys => Object.fromEntries([].concat(keys).filter(key => key in kept).map(key => [key, kept[key]])), set: async items => Object.assign(kept, items)},
      session: {get: async () => ({}), set: async () => {}}},
    tabs: {query: async () => [], onRemoved: events, onUpdated: events},
    webNavigation: {onCommitted: events}, alarms: {get: async () => ({}), onAlarm: events},
    action: {setBadgeText: async () => {}, setTitle: async () => {}},
  };
  t.after(() => { globalThis.chrome = before; });
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(String(url).startsWith('http://127.0.0.1:48993/'), 'only the stand-in app');
    return {ok: true, status: 200, json: async () => ({ok: true, latest})};
  });
  const {createTabReport} = await import('../../../../extension/tab-report.js');
  const reporter = createTabReport({WORKER: 'fixture', bootId: async () => 'boot', fillsNow, reportCorrections: () => {}, newer, keepMemory: async () => {}});
  const settle = async () => { for (let i = 0; i < 20; i++) await setImmediate(); };
  await settle();
  return {seen, kept, fillsNow, settle, report: async () => { await reporter.reportTabs(); await settle(); }, downloaded: async version => { await updateAvailable({version}); await settle(); }};
}

test('a store copy is known by the update address Chrome writes into its manifest', () => {
  assert.equal(storeCopy(STORE), true);
  assert.equal(storeCopy(UNPACKED), false);
});

test('the store is asked at once for a version not asked for yet, then every 6 hours, never when this copy is current', () => {
  const asked = {latest: '0.9.800', at: 1000};
  assert.equal(askNow({latest: '0.9.800', running: '0.9.700', now: 1000, newer}), true);
  assert.equal(askNow({latest: '0.9.800', running: '0.9.700', asked, now: 1000 + ASK_EVERY_MS - 1, newer}), false);
  assert.equal(askNow({latest: '0.9.800', running: '0.9.700', asked, now: 1000 + ASK_EVERY_MS, newer}), true);
  assert.equal(askNow({latest: '0.9.801', running: '0.9.700', asked, now: 1001, newer}), true);
  assert.equal(askNow({latest: '0.9.700', running: '0.9.700', now: 1000, newer}), false);
  assert.equal(askNow({latest: '', running: '0.9.700', now: 1000, newer}), false);
});

test('behind the app: a store copy asks the store once and does not reload its old files', async t => {
  const copy = await worker(t, {manifest: STORE, latest: '0.9.800'});
  await copy.report();
  assert.equal(copy.seen.checks, 1);
  assert.equal(copy.seen.reloads, 0);
  assert.equal(copy.kept.storeAsked.status, 'no_update');
});

test('a look Chrome refuses does not break the report or ask again at the next one', async t => {
  const copy = await worker(t, {manifest: STORE, latest: '0.9.800', check: async () => { throw new Error('refused'); }});
  await copy.report();
  assert.equal(copy.seen.checks, 1);
  assert.equal(copy.kept.storeAsked.latest, '0.9.800');
  await copy.report();
  assert.equal(copy.seen.checks, 1, 'not before ASK_EVERY_MS');
});

test('a downloaded update waits for the fill to end, then loads once', async t => {
  // reloadedFor: what the build before this one left behind when it reloaded for the app's version.
  const copy = await worker(t, {manifest: STORE, latest: '0.9.800', local: {reloadedFor: '0.9.800'}, check: async () => ({status: 'update_available', version: '0.9.800'})});
  copy.fillsNow.add(7);
  await copy.downloaded('0.9.800');
  assert.equal(copy.seen.reloads, 0, 'never in the middle of a fill');
  copy.fillsNow.clear();
  await copy.report();
  assert.equal(copy.seen.reloads, 1);
  await copy.report();
  assert.equal(copy.seen.reloads, 1, 'a reload that did not take is not repeated');
});

test('an unpacked copy keeps its own flow: it reloads for the app\'s version and never asks the store', async t => {
  const copy = await worker(t, {manifest: UNPACKED, latest: '0.9.800'});
  await copy.report();
  assert.equal(copy.seen.checks, 0);
  assert.equal(copy.seen.reloads, 1);
});

test('what the settings page says: up to date, an update, one on its way, or nothing when Chrome did not say', () => {
  const at = given => standingOf({latest: '0.9.800', running: '0.9.700', store: true, newer, ...given});
  assert.equal(at({running: '0.9.800'}), 'current');
  assert.equal(at({asked: {status: 'update_available'}}), 'update');
  assert.equal(at({asked: {status: 'no_update'}, ready: '0.9.800'}), 'update', 'downloaded, waiting for a fill to end');
  assert.equal(at({asked: {status: 'no_update'}}), 'on-way');
  assert.equal(at({asked: {status: 'throttled'}}), '');
  assert.equal(at({store: false}), 'update', 'an unpacked copy: the app has the newer files');
  assert.equal(at({latest: ''}), '');
});

test('the report keeps the standing for the settings page, with the version it is about', async t => {
  const copy = await worker(t, {manifest: STORE, latest: '0.9.700'});
  await copy.report();
  assert.deepEqual(copy.kept.versionStanding, {version: '0.9.700', standing: 'current'});
});

// PR #4614's review: an old reload for the app's version that loaded the same files read as "up to date" on the settings page, while the app said "update available".
test('a reload that changed nothing is never "up to date": only a checkout copy counts the version it reloaded for', async t => {
  const standing = async manifest => {
    const copy = await worker(t, {manifest, latest: '0.9.800', local: {reloadedFor: '0.9.800', storeAsked: {latest: '0.9.800', at: Date.now(), status: 'update_available'}}});
    await copy.report();
    return copy.kept.versionStanding.standing;
  };
  assert.equal(await standing(STORE), 'update');
  assert.equal(await standing(UNPACKED), 'update');
  assert.equal(await standing({version: '0.9'}), 'current', 'a checkout keeps its base version and runs the files it last loaded');
});
