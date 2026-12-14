// The toast "Jobadabra 0.9.58 is ready" (renderer/update-ready.js): once per version, never in a busy moment, and its step opens the pop-up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReadyNotice, readyToast} from '../../../renderer/update-ready.js';

const OFFER = {version: '0.9.58'};
function notice({told = ''} = {}) {
  const state = {quiet: false, told, shown: []};
  const it = createReadyNotice({quiet: () => state.quiet, claim: async version => state.told !== version && !!(state.told = version), toast: offer => state.shown.push(offer.version)});
  return {state, check: async offer => { it.hold(offer); await it.tell(); }, it};
}

test('a new version is said once, however often it is found; the next version is said again', async () => {
  const {state, check} = notice();
  for (const version of ['0.9.58', '0.9.58', '0.9.59', '0.9.59']) await check({version});
  assert.deepEqual(state.shown, ['0.9.58', '0.9.59']);
});

test('a version said before a restart is not said again', async () => {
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

test('a person who opened the pop-up by themselves is not told; going back to a stable version is no news', async () => {
  const {state, check, it} = notice();
  it.hold(OFFER); it.seen(); await it.tell(); await check(OFFER);
  await check({version: '0.9.40', rollback: true});
  assert.deepEqual(state.shown, []);
});

test('its one step opens the pop-up', () => {
  let opened = 0;
  const toast = readyToast(OFFER, () => { opened++; });
  assert.equal(toast.title, 'Jobadabra 0.9.58 is ready');
  toast.action.run();
  assert.equal(opened, 1);
});
