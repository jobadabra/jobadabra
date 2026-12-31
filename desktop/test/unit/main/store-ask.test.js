// Guard: privacy — no server-store question while the store is off or the site takes no yes, and none asked twice (lib/store-ask.js).
import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {due, reads, setReads, shown} from '../../../lib/store-ask.js';
import {WORDS_VERSION, withdraw} from '../../../lib/store-consent.js';

beforeEach(() => { process.env.JOBADABRA_SERVER_STORE = '1'; });
afterEach(() => { delete process.env.JOBADABRA_SERVER_STORE; });
function rig(answer = {open: true, agreed: false}) {
  let mine = {}, requests = 0;
  const storage = {settings: () => mine, saveSettings: patch => { mine = {...mine, ...patch}; }, secret: () => ''};
  return {storage, answer, requests: () => requests, options: {state: async () => { requests += 1; return answer; }}};
}
const PHONES = [{id: 'p1'}, {id: 'p2'}];

test('switched off: nothing is due and nothing is asked of the site', async () => {
  delete process.env.JOBADABRA_SERVER_STORE;
  const w = rig();
  assert.equal(await due(w.storage, PHONES, w.options), null);
  assert.equal(w.requests(), 0);
});

test('nothing is due while the site takes no yes', async () => {
  const w = rig({open: false, agreed: true});
  assert.equal(await due(w.storage, PHONES, w.options), null);
});

test('the copy is asked once; a no is not asked again, and no phone is asked about without the yes', async () => {
  const w = rig();
  const first = await due(w.storage, PHONES, w.options);
  assert.deepEqual(first, {question: 'copy'});
  shown(w.storage, first);
  assert.equal(await due(w.storage, PHONES, w.options), null);
});

test('after the yes, each phone once', async () => {
  const w = rig({open: true, agreed: true});
  for (const id of ['p1', 'p2']) {
    const next = await due(w.storage, PHONES, w.options);
    assert.deepEqual(next, {question: 'phone', id});
    shown(w.storage, next);
  }
  assert.equal(await due(w.storage, PHONES, w.options), null);
});

test('the line says what the site last confirmed for each phone, only with the yes and only on the computer that writes; a phone answered is not asked again', async () => {
  const w = rig({open: true, agreed: true});
  assert.equal(reads(w.storage, 'p1'), null, 'no yes');
  w.storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: 'now'}}});
  assert.equal(reads(w.storage, 'p1'), false);
  setReads(w.storage, 'p1', true);
  assert.deepEqual([reads(w.storage, 'p1'), reads(w.storage, 'p2')], [true, false]);
  assert.deepEqual(await due(w.storage, PHONES, w.options), {question: 'phone', id: 'p2'});
  setReads(w.storage, 'p1', false);
  assert.equal(reads(w.storage, 'p1'), false);
  setReads(w.storage, 'p1', true);
  for (const storeStopped of ['taken', 'not trusted', 'restarted']) { w.storage.saveSettings({storeStopped}); assert.equal(reads(w.storage, 'p1'), null); }
  w.storage.saveSettings({storeStopped: null});
  await withdraw(w.storage, {call: async () => ({ok: true})});
  w.storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: 'later'}}});
  assert.equal(reads(w.storage, 'p1'), false, 'a new yes starts with no phone');
});
