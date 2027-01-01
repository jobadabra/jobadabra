// Guard: data — on a moved computer a lost or damaged settings file, or a lost record of what was carried, never empties the account and never takes a change without a copy aside (lib/store/carry.js, lib/pipeline-env.js ensureConfig).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {ensureConfig} from '../../../lib/pipeline-env.js';
import {createStorage} from '../../../lib/storage.js';
import {bookAfterMove, carry, heldNow} from '../../../lib/store/carry.js';
import {cacheFolder} from '../../../lib/store/text-files.js';

const plain = {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()};
const CONFIG = ['search.json', 'preferences.json', 'sources.json', 'scout_seeds.json'];
const mine = name => JSON.stringify({made_up: name, locations: {preferred: ['Nowhereville']}});

/** A moved computer whose four settings files and search row are on a made-up account. */
async function moved() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-lost-')), plain);
  storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'made-up-account');
  storage.saveSettings({store: 'server'});
  const cache = cacheFolder(storage, 'made-up-account'), files = new Map(), rows = new Map();
  const call = async (_, entity, method, args = {}) => {
    if (entity === 'sync') return method === 'store' ? 'first' : true;
    if (entity === 'interviews') return [];
    if (entity === 'settings') return method === 'get' ? structuredClone(rows.get(args.id) ?? null) : void rows.set(args.id, structuredClone(args.data));
    if (method === 'held') return [...files].map(([name, data]) => ({name, sha256: createHash('sha256').update(data).digest('hex'), rev: 1}));
    if (method === 'gone') return [];
    if (method === 'put') return void files.set(args.name, fs.readFileSync(args.path).subarray(args.from, args.from + args.size));
    if (method === 'delete') return void files.delete(args.name);
    fs.writeFileSync(args.path, files.get(args.name));
    return true;
  };
  for (const name of CONFIG) storage.writeText(`config/${name}`, mine(name));
  const run = () => carry(storage, {call, cache, boards: async () => [], agreed: () => true});
  await run();
  const file = name => path.join(storage.dir, 'config', name);
  const held = () => Object.fromEntries([...files].map(([name, data]) => [name, data.toString()]));
  return {storage, cache, files, rows, run, file, held, before: {files: held(), search: structuredClone(rows.get('search'))}};
}
const restored = (it, name) => assert.equal(JSON.parse(fs.readFileSync(it.file(name), 'utf8')).made_up, name);
const untouched = it => { assert.deepEqual(it.held(), it.before.files); assert.deepEqual(it.rows.get('search'), it.before.search); };

test('a missing settings file gets no example in its place on a moved computer: the account\'s comes back', async () => {
  const it = await moved();
  for (const name of CONFIG) fs.rmSync(it.file(name));
  ensureConfig(it.storage);   // the next start
  for (const name of CONFIG) assert.equal(fs.existsSync(it.file(name)), false, `${name} was seeded`);
  await it.run();
  for (const name of CONFIG) restored(it, name);
  await it.run();
  untouched(it);
});

test('a computer that has not moved, or whose account holds no such file, still starts from the examples', async () => {
  const it = await moved();
  for (const name of CONFIG) fs.rmSync(it.file(name));
  it.storage.saveSettings({store: 'sqlite'});
  ensureConfig(it.storage);
  for (const name of CONFIG) assert.equal(fs.existsSync(it.file(name)), true);
  const fresh = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-lost-')), plain);
  fresh.saveSettings({store: 'server'});
  ensureConfig(fresh);
  for (const name of CONFIG) assert.equal(fs.existsSync(path.join(fresh.dir, 'config', name)), true);
});

test('with the record of what was carried lost, a change not yet sent is replaced only with a copy of it aside', async () => {
  for (const book of ['', '{"files": {"conf', null]) {
    const it = await moved();
    it.storage.writeText('config/search.json', JSON.stringify({made_up: 'not sent yet'}));
    it.storage.saveSettings({acceptConsents: false});
    const record = path.join(it.cache, 'carried.json');
    if (book === null) fs.rmSync(record); else fs.writeFileSync(record, book);
    await it.run();
    const kept = fs.readdirSync(it.cache).filter(name => name.startsWith('before-account-')).map(name => fs.readFileSync(path.join(it.cache, name), 'utf8'));
    assert.ok(kept.some(text => text.includes('not sent yet')), 'the search settings are nowhere');
    assert.ok(kept.some(text => text.includes('"acceptConsents":false')), 'the switch is nowhere');
    untouched(it);
  }
});

test('the record of what was carried is replaced whole, never written over in place', async () => {
  const it = await moved(), record = path.join(it.cache, 'carried.json');
  const inode = () => fs.statSync(record).ino;
  let last = inode();
  it.storage.writeText('config/search.json', mine('again'));
  await it.run();
  assert.notEqual(inode(), last, 'carry wrote it in place');
  last = inode();
  bookAfterMove(it.storage, it.cache, heldNow(it.storage, []));
  assert.notEqual(inode(), last, 'the move wrote it in place');
});
