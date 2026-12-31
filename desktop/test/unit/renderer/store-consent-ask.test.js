// Guard: privacy — the server-store questions show the approved words only when the site takes a yes, and record one only for a press of the yes button (renderer/store-consent-ask.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {askSensitive, askStore} = await import('../../../renderer/store-consent-ask.js');
const {SENSITIVE_WORDS, STORE_WORDS} = await import('../../../renderer/store-consent-words.js');

function rig({open = true, said = true, kept = true} = {}) {
  const shown = [], given = [];
  return {shown, given, pilot: {storeConsentOpen: async () => open, storeConsentGive: async kind => { given.push(kind); return {ok: kept}; }}, ask: async words => { shown.push(words); return said; }};
}

test('closed: no window, nothing recorded', async () => {
  const w = rig({open: false});
  assert.equal(await askStore(w), false);
  assert.deepEqual([w.shown, w.given], [[], []]);
});

test('only the yes button records a yes; a no and a closed window record nothing', async () => {
  for (const said of [false, null]) {
    const w = rig({said});
    assert.equal(await askSensitive(w), false);
    assert.deepEqual(w.given, []);
  }
  const w = rig();
  assert.equal(await askSensitive(w), true);
  assert.deepEqual(w.shown, [SENSITIVE_WORDS]);
  assert.deepEqual(w.given, ['sensitive']);
});

test('true only once the site kept it; each question records its own kind', async () => {
  assert.equal(await askStore(rig({kept: false})), false);
  const w = rig();
  await askStore(w);
  assert.deepEqual([w.shown, w.given], [[STORE_WORDS], ['store']]);
});
