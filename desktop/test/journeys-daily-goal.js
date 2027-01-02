// Guard: data — a moved computer and the iPhone count toward one daily applications goal, whichever of the two set it (lib/store/carry.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../lib/storage.js';
import {carry} from '../lib/store/carry.js';

const plain = {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()};

test('scenario: the goal is 20 on the computer and the iPhone says 0 / 5; then the iPhone sets 8', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-goal-')), plain), rows = new Map();
  const call = async (_, entity, method, args = {}) => {
    if (entity === 'sync') return method === 'store' ? 'first' : true;
    if (entity === 'settings') return method === 'get' ? structuredClone(rows.get(args.id) ?? null) : void rows.set(args.id, structuredClone(args.data));
    return [];
  };
  const run = () => carry(storage, {call, cache: path.join(storage.dir, 'cache'), boards: async () => [], agreed: () => true});
  const read = name => JSON.parse(storage.readText(`config/${name}.json`));
  storage.writeText('config/search.json', '{"locations": ["Lugano"]}');
  storage.writeText('config/preferences.json', '{"daily_applications_target": 20, "min_fit": 70}');
  await run();
  assert.deepEqual(rows.get('search'), {locations: ['Lugano'], preferences: {daily_applications_target: 20}});   // what the site's Focus counts toward
  rows.set('search', {locations: ['Lugano'], preferences: {daily_applications_target: 8}});   // the iPhone's goal button
  await run();
  assert.deepEqual(read('preferences'), {daily_applications_target: 8, min_fit: 70});
  assert.deepEqual(read('search'), {locations: ['Lugano']});
});
