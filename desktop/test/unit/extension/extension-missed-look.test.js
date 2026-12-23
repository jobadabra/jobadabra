// The 30 s look at a loaded page nobody had looked at (extension/tab-report.js considerMissed).
// Why (owner's log, 23 Dec 2026, 0.9.107): a form that was the person's to finish was "looked at now" every 30 s for hours: it may not be filled, so the look returned before the tab was marked as taken.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const URL_ = 'https://job-boards.greenhouse.io/acme/jobs/1';
const local = {}, session = {};
const pick = (store, keys) => (keys == null ? {...store} : Object.fromEntries([keys].flat().filter(key => key in store).map(key => [key, store[key]])));
const area = store => ({get: async keys => pick(store, keys), set: async items => { Object.assign(store, items); }, remove: async () => {}});
// Every part of Chrome the worker's modules only register with answers with nothing.
const nothing = () => new Proxy(function () {}, {get: (_, name) => (name === 'then' ? undefined : nothing()), apply: () => Promise.resolve(undefined)});
const real = {storage: {local: area(local), session: area(session), onChanged: nothing()},
  tabs: {get: async id => ({id, status: 'complete', url: URL_}), query: async () => [], onRemoved: nothing(), onUpdated: nothing()},
  scripting: {executeScript: async () => [{result: ''}]}, runtime: {id: 'x', getManifest: () => ({version: '0'}), onMessage: nothing(), onStartup: nothing(), onInstalled: nothing()}};
globalThis.chrome = new Proxy(real, {get: (kept, name) => (name in kept ? kept[name] : nothing())});
globalThis.__jobadabraBackgroundOwned = true;
globalThis.fetch = async () => { throw new Error('no app in this test'); };

test('a page that may not be filled is left alone, not looked at again every 30 s', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1_000_000});
  const {createTabReport} = await import('../../../../extension/tab-report.js');
  const {initFillFlow} = await import('../../../../extension/fill-flow.js');
  const looks = [], started = new Set();
  let handedOn = true;
  initFillFlow({started, fillOpenedTab: async () => null, reportFlow: async () => {}, progress: async () => {}, onPage: async () => true});
  const report = createTabReport({WORKER: 'w', armedLogged: new Set(), bootId: async () => 'b', fillsNow: new Map(), jobOf: async () => URL_, keepMemory: async () => {}, newer: () => false,
    readyHandoff: {takeLate: async id => { looks.push(id); return handedOn; }}, reportCorrections: async () => {}, started});
  Object.assign(session, {'armed:7': true, 'session:7': 's1'});
  local.backgroundOwner = 'o1';
  for (const [name, row] of [['the person\'s to finish', {tab: 7, manualRequired: true}], ['held for Send', {tab: 7, reviewReady: true}], ['a Send pressed', {tab: 7, attempt: 'a1'}]]) {
    local.backgroundApplySessions = {s1: row};
    await report.considerMissed();
    assert.deepEqual(looks, [], name);
  }
  local.backgroundApplySessions = {s1: {tab: 7}};
  session['submit:7'] = {at: 1_000_000};
  await report.considerMissed();
  assert.deepEqual(looks, [], 'the person\'s own Submit is still being judged');
  delete session['submit:7'];
  await report.considerMissed();
  assert.deepEqual(looks, [7], 'the control: a page that may be filled is looked at');
  [looks.length, handedOn, session['judged:7']] = [0, false, true];
  await report.considerMissed();
  await report.considerMissed();
  assert.deepEqual(looks, [7], 'after a confirmed Submit the run is ended once, never again every 30 s');
});
