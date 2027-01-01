// The line "Reads your copy" in the list of phones across a move to another account and back, with the real store modules. Never our real site.
// Why (1 Jan 2027, second reading of #5532): the move dropped the record, so a phone our site may still allow read "off", with no "Turn off".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {began, moved} from '../lib/account-move.js';
import {due, reads, setReads, setUnknown} from '../lib/store-ask.js';
import {forgetPhones, WORDS_VERSION} from '../lib/store-consent.js';

test('scenario: a phone allowed, the computer moved to another account and back: the line never says off, and the question is asked again', async t => {
  process.env.JOBADABRA_SERVER_STORE = '1';
  t.after(() => { delete process.env.JOBADABRA_SERVER_STORE; });
  const kept = {}, storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: () => ''};
  const yes = () => storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: '2027-01-01T10:00:00.000Z'}}});
  yes();
  setReads(storage, 'p1', true);
  for (const to of ['other@example.com', 'alex@example.com']) { began(storage, to); moved(storage); }
  yes();
  assert.equal(reads(storage, 'p1'), 'unknown');
  assert.deepEqual(await due(storage, [{id: 'p1'}], {state: async () => ({open: true, agreed: true})}), {question: 'phone', id: 'p1'});
  setUnknown(storage, 'p1');   // "Allow", and the answer is lost
  assert.equal(reads(storage, 'p1'), 'unknown');
  setReads(storage, 'p1', false);
  assert.equal(reads(storage, 'p1'), false);
});

test('scenario: allowed on one account, the copy deleted on the next: off there, and still not claimed off after the move back', t => {
  process.env.JOBADABRA_SERVER_STORE = '1';
  t.after(() => { delete process.env.JOBADABRA_SERVER_STORE; });
  const kept = {}, storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: () => ''};
  const yes = () => storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: '2027-01-01T10:00:00.000Z'}}});
  const move = to => { began(storage, to); moved(storage); };
  yes();
  setReads(storage, 'p1', true);
  move('other@example.com');
  forgetPhones(storage);   // that account has no copy, or it was deleted there
  yes();
  assert.equal(reads(storage, 'p1'), false);
  move('alex@example.com');
  yes();
  assert.equal(reads(storage, 'p1'), 'unknown');
});
