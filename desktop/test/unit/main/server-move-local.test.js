// The move to our servers from a computer whose data is its own (a person who never used Notion): offered, read from this computer, its files left as they are, and back to this computer when our
// servers say no. Why (3 Jan 2027, first testers): the move was offered only with Notion connected. Guards lib/server-move.js.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createStorage} from '../../../lib/storage.js';
import {FOLDER} from '../../../lib/home-move.js';
import {holds} from '../../../lib/notion-sent-look.js';
import {moveBackToThisComputer} from '../../../lib/server-move-back.js';
import {moveToOurServers, offered, sourceOf, standing} from '../../../lib/server-move.js';
import {WHOLE_WORDS} from '../../../lib/store-consent.js';
import {cacheFolder} from '../../../lib/store/server.js';

const DONE = {ok: true, counts: {applications: 2}, held: {applications: 2, files: 1}, joined: [], left: []};

function home(settings = {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-local-move-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', storeConsent: {yes: {version: WHOLE_WORDS}}, ...settings});
  for (const [name, value] of [['JOBADABRA_DEVICE_TOKEN', 'DT1.a.b'], ['JOBADABRA_DEVICE_ACCOUNT', 'acc_one']]) storage.setSecret(name, value);
  fs.mkdirSync(storage.path('data'), {recursive: true});
  fs.writeFileSync(storage.path('data/tracker.sqlite'), 'the local data');
  fs.writeFileSync(storage.path('profile.md'), 'the local profile');
  return storage;
}
function world(storage, commit = {ok: true}) {
  const asked = [];
  const run = async (_storage, args) => {
    asked.push(args);
    const cache = path.join(storage.path(FOLDER), path.relative(storage.path('data'), cacheFolder(storage, 'acc_one')));
    fs.mkdirSync(cache, {recursive: true}); fs.writeFileSync(path.join(cache, 'tracker.sqlite'), 'the cache');
    return {code: 0, stdout: JSON.stringify(DONE)};
  };
  const call = async (_storage, act) => (act === 'commit' ? commit : {ok: true});
  return {asked, options: {run, call, log: () => {}, wait: async () => {}, boardsOf: async () => undefined}};
}
const localUntouched = storage => [fs.readFileSync(storage.path('data/tracker.sqlite'), 'utf8'), fs.readFileSync(storage.path('profile.md'), 'utf8')];

test('offered with the data on this computer, not with runs of its own in the cloud', () => {
  assert.equal(offered(home()), true);
  assert.equal(offered(home({telegramCloud: true})), false);
});

test('moved: read from this computer, its files stay, and nothing of Notion is held or looked for', async () => {
  const storage = home(), {asked, options} = world(storage);
  fs.writeFileSync(storage.path('data/notion-at-the-move.json'), '{}');   // an older move's reading
  assert.equal((await moveToOurServers(storage, options)).ok, true);
  assert.deepEqual([asked[0].slice(0, 5), storage.settings().store, standing(storage).from], [['src.stores.move', '--from', 'sqlite', '--to', 'server'], 'server', 'sqlite']);
  assert.deepEqual(localUntouched(storage), ['the local data', 'the local profile']);
  assert.equal(sourceOf(storage), 'sqlite');   // still known once done: the window's last words are not Notion's
  assert.ok(!fs.existsSync(storage.path('data/notion-at-the-move.json')));
  assert.ok(!holds(storage).some(reason => reason.startsWith('notion')));
});

test('refused at the commit: the data is on this computer again, not Notion', async () => {
  const storage = home(), {options} = world(storage, {ok: false, status: 409, why: 'counts'});
  const done = await moveToOurServers(storage, options);
  assert.deepEqual([done.ok, storage.settings().store, standing(storage).from], [false, 'sqlite', 'sqlite']);
  assert.deepEqual(localUntouched(storage), ['the local data', 'the local profile']);
});

test('moved back: the account\'s data is this computer\'s home, the copy from before the move is set aside whole, and it can move again', async () => {
  const storage = home(), there = world(storage);
  assert.equal((await moveToOurServers(storage, there.options)).ok, true);
  const run = async () => {
    fs.mkdirSync(path.join(storage.path(FOLDER), 'texts'), {recursive: true});
    fs.writeFileSync(path.join(storage.path(FOLDER), 'tracker.sqlite'), 'from the account');
    fs.writeFileSync(path.join(storage.path(FOLDER), 'texts', 'profile.md'), 'the profile from the account');
    return {code: 0, stdout: JSON.stringify(DONE)};
  };
  const done = await moveBackToThisComputer(storage, {...there.options, run, level: async () => ({failed: []})});
  assert.deepEqual([done.ok, storage.settings().store, localUntouched(storage)], [true, 'sqlite', ['from the account', 'the profile from the account']]);
  assert.deepEqual(['data/tracker.sqlite', 'profile.md'].map(name => fs.readFileSync(path.join(done.backup, name), 'utf8')), ['the local data', 'the local profile']);
  assert.equal(offered(storage), true);
});
