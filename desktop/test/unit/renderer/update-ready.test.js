// The pop-up about a new version opens by itself (renderer/update-ready.js): once per version, never in a busy moment.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReadyNotice} from '../../../renderer/update-ready.js';

const OFFER = {version: '0.9.58'};
function notice({told = ''} = {}) {
  const state = {quiet: false, told, shown: []};
  const it = createReadyNotice({quiet: () => state.quiet, claim: async version => state.told !== version && !!(state.told = version), open: offer => state.shown.push(offer.version)});
  return {state, check: async offer => { it.hold(offer); await it.tell(); }, it};
}

test('a new version opens the pop-up once, however often it is found; the next version opens it again', async () => {
  const {state, check} = notice();
  for (const version of ['0.9.58', '0.9.58', '0.9.59', '0.9.59']) await check({version});
  assert.deepEqual(state.shown, ['0.9.58', '0.9.59']);
});

test('a version shown before a restart is not shown again', async () => {
  const {state, check} = notice({told: '0.9.58'});
  await check(OFFER);
  assert.deepEqual(state.shown, []);
});

test('while forms are filled or a dialog is open it waits, then comes', async () => {
  const {state, check, it} = notice();
  state.quiet = true;
  await check(OFFER);
  assert.deepEqual([state.shown, state.told], [[], '']);
  state.quiet = false;
  await it.tell();
  assert.deepEqual(state.shown, ['0.9.58']);
});

test('a person who opened the pop-up by themselves does not get it again; going back to a stable version is no news', async () => {
  const {state, check, it} = notice();
  it.hold(OFFER); it.seen(); await it.tell(); await check(OFFER);
  await check({version: '0.9.40', rollback: true});
  assert.deepEqual(state.shown, []);
});
