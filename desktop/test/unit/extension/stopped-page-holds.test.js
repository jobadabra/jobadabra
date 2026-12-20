// A hand-over that ends the run (Stop, Cancel) also stops the page in the hidden browser: the fill already running there ends at its next stage (page/guard-gate.js). Any other hand-over keeps
// the page as it was, so a question can still be answered in place. extension/background-apply.js pollBackgroundApply over a fictional chrome and app; no browser.
// Why (19 Dec 2026, the owner's log): forms marked "stopped" at 04:31:36 were still being filled at 04:34.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const ids = ['s-stop', 's-cancel', 's-ask'], reasons = {'s-stop': 'stopped', 's-cancel': 'cancelled', 's-ask': 'incomplete_or_uncertain'};
const local = {backgroundOwner: 'o1', backgroundApplySessions: Object.fromEntries(ids.map((id, n) => [id, {session: id, mode: 'auto', tab: n + 1, window: 1, url: `https://jobs.example.test/${n}`, manualRequired: false}]))};
const held = [];
const pick = (store, keys) => Object.fromEntries([].concat(keys).filter(name => name in store).map(name => [name, store[name]]));
globalThis.chrome = {
  runtime: {getManifest: () => ({version: 'test'})},
  storage: {local: {get: async keys => pick(local, keys), set: async value => { Object.assign(local, structuredClone(value)); }}, session: {get: async () => ({}), set: async () => {}, remove: async () => {}}},
  tabs: {get: async id => ({id, windowId: 1, url: local.backgroundApplySessions[ids[id - 1]].url})},
  windows: {update: async () => ({})},
  scripting: {executeScript: async ({target, func}) => { const window = {}; new Function('window', `(${func.toString()})()`)(window); if (window.__jobadabraStopped) held.push([target.tabId, target.allFrames]); return []; }},
};

test('a Stop and a Cancel stop the page in every frame, once; a question does not', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ok: true, status: 200, json: async () => ({ok: true, jobs: [], checks: [], closes: [], handoffs: ids.map(id => ({session: id, reason: reasons[id], reveal: false}))})}));
  const {pollBackgroundApply} = await import('../../../../extension/background-apply.js');
  const config = {workerUrl: 'http://127.0.0.1:47111', token: 'fictional'};
  assert.equal(await pollBackgroundApply(config), true);
  assert.deepEqual(held, [[1, true], [2, true]]);
  await pollBackgroundApply(config);
  assert.equal(held.length, 2, 'not again on every poll');
  assert.deepEqual(ids.map(id => local.backgroundApplySessions[id].manualRequired), [true, true, true]);
});

test('a page that cannot be held does not keep the other stopped pages filling', async t => {
  const {pollBackgroundApply} = await import('../../../../extension/background-apply.js');
  assert.ok(pollBackgroundApply);
  for (const id of ids) Object.assign(local.backgroundApplySessions[id], {manualRequired: false, pageHeld: false});
  held.length = 0;
  const read = globalThis.chrome.storage.local.get;
  let reads = 0;
  t.mock.method(globalThis.chrome.storage.local, 'get', async keys => { if (keys === 'backgroundApplySessions' && reads++ === 0) throw new Error('the storage did not answer'); return read(keys); });
  assert.equal(await globalThis.__jobPilottoBackgroundSessions.hold(['s-stop', 's-cancel']), 1);
  assert.deepEqual(held, [[2, true]]);
});
