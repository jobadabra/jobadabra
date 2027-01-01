// Guard: data — a moved computer that starts with a settings file gone never puts an example there and never empties the account (lib/pipeline-env.js ensureConfig, lib/store/carry.js).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {ensureConfig} from '../lib/pipeline-env.js';
import {createStorage} from '../lib/storage.js';
import {carry} from '../lib/store/carry.js';
import {cacheFolder} from '../lib/store/text-files.js';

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

test('scenario: a moved computer starts with its settings files gone: a missing settings file gets no example in its place on a moved computer: the account\'s comes back', async () => {
  const it = await moved();
  for (const name of CONFIG) fs.rmSync(it.file(name));
  ensureConfig(it.storage);   // the next start
  for (const name of CONFIG) assert.equal(fs.existsSync(it.file(name)), false, `${name} was seeded`);
  await it.run();
  for (const name of CONFIG) restored(it, name);
  await it.run();
  untouched(it);
});

test('scenario: a computer that has not moved, or whose account holds no such file, still starts from the examples', async () => {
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
