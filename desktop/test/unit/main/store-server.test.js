// Guard: data — the window and the engine keep one account's texts in the same folder, and every change the window makes goes through the engine,
// which is what sends it to the account (lib/store/server.js, src/stores/server.py).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import * as server from '../../../lib/store/server.js';

const storage = () => createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-server-store-')), {encrypt: value => value, decrypt: value => value});

test('the cache folder is the one the engine computes: data/account/<hash of the account>', () => {
  const one = storage();
  // sha256('a@b.c') and sha256(''), first 16 characters, as src/stores/server.py cache_env.
  assert.equal(server.cacheFolder(one, 'a@b.c'), path.join(one.path('data'), 'account', 'd648b243a3e817ea'));
  assert.equal(server.cacheFolder(one), path.join(one.path('data'), 'account', 'e3b0c44298fc1c14'));
});

test('two quick edits of one page both stay, though each save takes a while', async () => {
  const one = storage(), file = path.join(server.cacheFolder(one, 'a'), 'texts', 'profile.md');
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const call = async (...args) => { await new Promise(done => setTimeout(done, 5)); fs.writeFileSync(file, args[3].markdown); };
  const opened = server.open(one, {account: 'a', call});
  await Promise.all([opened.page('profile').append(['first']), opened.page('profile').append(['second'])]);
  assert.match(await opened.page('profile').text(), /first\nsecond/);
});

test('a page reads the cache and writes through the engine, never the file itself', async () => {
  const one = storage(), calls = [];
  const opened = server.open(one, {account: 'a@b.c', call: async (...args) => { calls.push(args.slice(1)); }});
  assert.equal(await opened.page('profile').text(), '');
  await opened.page('profile').write('# Me');
  assert.deepEqual(calls, [['texts', 'set', {name: 'profile', markdown: '# Me\n'}]]);
  assert.equal(fs.existsSync(server.cacheFolder(one, 'a@b.c')), false);
  await opened.page('portrait').write('derived');
  assert.equal(calls.length, 1, 'the portrait stays on this computer');
});
