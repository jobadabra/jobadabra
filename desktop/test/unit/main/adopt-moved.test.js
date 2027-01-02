// Guard: data. A fresh computer takes the data on our servers (lib/adopt-moved.js) only when asked, only with nothing of its own, and never over an unfinished move. Made-up data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {adoptMoved, untouched} from '../../../lib/adopt-moved.js';
import {ensureConfig} from '../../../lib/pipeline-env.js';
import {createStorage} from '../../../lib/storage.js';

function fresh() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-adopt-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({setupDone: true});
  storage.setSecret('JOBADABRA_DEVICE_TOKEN', 'DT1.a.b');
  storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_one');
  return storage;
}
const MOVED = {ok: true, state: 'moved', moveId: 'move-0001'};
const take = (storage, more = {}) => {
  let asked = 0;
  const done = adoptMoved(storage, {on: true, call: async () => MOVED, moving: () => false, consent: async () => {}, read: async () => {}, log: () => {}, ask: async () => { asked++; return true; }, ...more});
  return done.then(answer => ({answer, asked, store: storage.settings().store}));
};

test('the settings files every first start writes are the app\'s own; a changed one is the person\'s', () => {
  const storage = fresh();
  ensureConfig(storage);
  assert.equal(untouched(storage), true);
  storage.writeText('config/search.json', '{"role_keywords": ["made up"]}');
  assert.equal(untouched(storage), false);
});

test('asked, then the account is this computer\'s home as after a move', async () => {
  const storage = fresh();
  let read = 0;
  assert.deepEqual(await take(storage, {read: async () => { read++; }}), {answer: 'adopted', asked: 1, store: 'server'});
  assert.equal(read, 1, 'the account is read in at once, before the screen is drawn again');
  assert.equal(storage.settings().setupDone, true, 'a new computer is not sent through setup over the account\'s data');
  assert.equal(storage.settings().afterImport.servers, true, 'Focus lists what to connect, AI first');
  assert.deepEqual(storage.settings().serverMove, {id: 'move-0001', account: 'acc_one', to: 'server', state: 'done'});
});
test('a no, the switch off, and an account that is not surely moved change nothing', async () => {
  assert.deepEqual(await take(fresh(), {ask: async () => false}), {answer: 'declined', asked: 0, store: undefined});
  assert.equal((await take(fresh(), {on: false})).answer, 'off');
  for (const said of [{ok: true, state: 'moving'}, {ok: true, state: 'mac'}, {ok: false, status: 0}]) {
    assert.deepEqual(await take(fresh(), {call: async () => said}), {answer: 'not moved', asked: 0, store: undefined});
  }
});
test('anything of the person\'s own, or a move here, keeps the computer as it is, without a question', async () => {
  const own = [
    s => s.saveSettings({serverMove: {state: 'copying', to: 'server'}}),
    s => s.saveSettings({notionIds: {NOTION_PROFILE_PAGE_ID: 'page'}}),
    s => s.setSecret('NOTION_TOKEN', 'ntn_made_up'),
    s => s.writeText('profile.md', 'made up'),
    s => fs.writeFileSync(s.path('cv.pdf'), 'made up'),
    s => fs.mkdirSync(path.join(s.path('data'), 'account', 'abc'), {recursive: true}),
    s => { fs.mkdirSync(s.path('data'), {recursive: true}); fs.writeFileSync(path.join(s.path('data'), 'tracker.sqlite'), 'not a database'); },
  ];
  for (const [index, change] of own.entries()) {
    const storage = fresh();
    change(storage);
    assert.equal(untouched(storage), false, `case ${index}`);
    assert.equal((await take(storage)).asked, 0, `case ${index}`);
  }
  assert.deepEqual(await take(fresh(), {moving: () => true}), {answer: 'kept', asked: 0, store: undefined});
});
test('something written while the question stood stops it', async () => {
  const storage = fresh();
  const got = await take(storage, {ask: async () => { storage.writeText('profile.md', 'typed meanwhile'); return true; }});
  assert.deepEqual([got.answer, got.store], ['changed', undefined]);
});
