// Guard: privacy — the server-store question shows the approved words only when the site takes a yes, and records one only for a press of the yes button (renderer/store-consent-ask.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {askPhoneCopy, askPhoneCopyFrom, askStore} = await import('../../../renderer/store-consent-ask.js');
const {PHONE_COPY_WORDS, PHONE_MOVED_WORDS, STORE_WORDS} = await import('../../../renderer/store-consent-words.js');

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

test('a phone is given the copy only by its Allow press, for that phone; nothing is shown while the site takes no yes', async () => {
  for (const [given, allowed] of [[{open: false}, []], [{said: false}, []], [{said: null}, []], [{}, [['p1', true]]]]) {
    const w = rig(given), asked = [];
    w.pilot.phoneStoreAccess = async (...args) => { asked.push(args); return {ok: true}; };
    assert.equal(await askPhoneCopy('p1', w), allowed.length === 1);
    assert.deepEqual(asked, allowed);
    if (allowed.length) assert.deepEqual(w.shown, [PHONE_COPY_WORDS]);
  }
});

test('from the list of phones, the list closes before the question opens and comes back after it', async () => {
  const did = [];
  let open = true;
  const dialog = {close: () => { open = false; did.push('list closed'); }};
  const pilot = {storeConsentOpen: async () => true, phoneStoreAccess: async () => { did.push('allowed'); return {ok: true}; }};
  const ask = async () => { if (open) return null; did.push('asked'); return true; };   // consent-ask.js: nothing opens over an open dialog
  assert.equal(await askPhoneCopyFrom(dialog, 'p1', async () => { open = true; did.push('list back'); }, {pilot, ask}), true);
  assert.deepEqual(did, ['list closed', 'asked', 'allowed', 'list back']);
});

// Second reading of #5532 (1 Jan 2027): with our site unreachable, "Turn on" closed the list and opened it again with nothing said.
test('from the list of phones, a site that cannot be reached is said; the question asked by itself just stays away', async () => {
  const pilot = {storeConsentOpen: async () => false}, ask = async () => { throw new Error('no question'); };
  assert.equal(await askPhoneCopyFrom({close() {}}, 'p1', async () => {}, {pilot, ask}), 'failed');
  assert.equal(await askPhoneCopy('p1', {pilot, ask}), false);
});

test('the question names which phone it means, and an Allow that is kept says so at once', async () => {
  const w = rig(), waited = [];
  w.pilot.phoneState = async () => ({phones: [{id: 'p1', name: 'iPhone 16 Pro', allowed: '2026-12-24T09:41:00'}]});
  w.pilot.phoneStoreAccess = async () => ({ok: true, waiting: true});
  assert.equal(await askPhoneCopy('p1', {...w, waits: words => waited.push(words.title)}), true);
  assert.deepEqual(w.shown[0].lines, ['iPhone 16 Pro · Connected Dec 24']);
  assert.deepEqual(waited, ['This iPhone will be allowed as soon as this computer can reach your account.']);
});

test('once the data is on our servers the phone question says so, not "copy"', async () => {
  const w = rig({said: false});
  w.pilot.phoneState = async () => ({moved: true, phones: []});
  await askPhoneCopy('p1', w);
  w.pilot.phoneState = async () => ({moved: false, phones: []});
  await askPhoneCopy('p1', w);
  assert.deepEqual(w.shown, [PHONE_MOVED_WORDS, PHONE_COPY_WORDS]);
});
