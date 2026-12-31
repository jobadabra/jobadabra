// Guard: privacy — the server-store question shows the approved words only when the site takes a yes, and records one only for a press of the yes button (renderer/store-consent-ask.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {askStore} = await import('../../../renderer/store-consent-ask.js');
const {STORE_WORDS} = await import('../../../renderer/store-consent-words.js');

function rig({open = true, said = true, kept = true} = {}) {
  const shown = [];
  let given = 0, told = 0;
  return {shown, given: () => given, told: () => told, announce: () => { told += 1; }, pilot: {storeConsentOpen: async () => open, storeConsentGive: async () => { given += 1; return {ok: kept}; }}, ask: async words => { shown.push(words); return said; }};
}

test('closed: no window, nothing recorded', async () => {
  const w = rig({open: false});
  assert.equal(await askStore(w), false);
  assert.deepEqual([w.shown, w.given()], [[], 0]);
});

test('only the yes button records a yes; a no and a closed window record nothing', async () => {
  for (const said of [false, null]) {
    const w = rig({said});
    assert.equal(await askStore(w), false);
    assert.equal(w.given(), 0);
  }
  const w = rig();
  assert.equal(await askStore(w), true);
  assert.deepEqual([w.shown, w.given(), w.told()], [[STORE_WORDS], 1, 1]);
});

test('true only once the site kept it, and only then is the window told', async () => {
  const w = rig({kept: false});
  assert.equal(await askStore(w), false);
  assert.equal(w.told(), 0);
});
