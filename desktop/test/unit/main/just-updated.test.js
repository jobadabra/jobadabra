// After an update the window is told the version and its changelog page once (lib/just-updated.js, owner, 14 Dec 2026); a fresh install and the same version are told nothing.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {updateStep} from '../../../lib/analytics.js';
import {registerDiscoveryHandlers} from '../../../lib/discovery-handlers.js';
import {noteUpdate, takeUpdate} from '../../../lib/just-updated.js';

const started = (last, now) => { noteUpdate(updateStep(last, now)); return takeUpdate(); };
const page = version => ({version, url: `https://www.jobadabra.top/changelog/${version}`});
beforeEach(() => noteUpdate(null));

test('the first start after an update gives that version and its own page, stable or beta', () => {
  assert.deepEqual(started('0.9.54', '0.9.55'), page('0.9.55'));
  assert.deepEqual(started('0.9.55', '0.9.56-beta.1'), page('0.9.56-beta.1'));
});

test('a fresh install, the same version and a step back to an older one say nothing', () => {
  for (const [last, now] of [[undefined, '0.9.55'], ['0.9.55', '0.9.55'], ['0.9.56', '0.9.55']]) assert.equal(started(last, now), null, `${last} -> ${now}`);
});

test('the window hears it once, through its own channel: a reload says nothing again', async () => {
  let ask;
  registerDiscoveryHandlers({DEMO: true, ipcMain: {handle: (_, run) => { ask = run; }}, storage: {}, track() {}, env: {}});
  noteUpdate(updateStep('0.9.54', '0.9.55'));
  assert.deepEqual([await ask(null, {ask: 'updated'}), await ask(null, {ask: 'updated'})], [{...page('0.9.55'), card: false}, null]);
});
