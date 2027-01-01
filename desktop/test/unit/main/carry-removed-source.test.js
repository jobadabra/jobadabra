// A CV the person removed in the app (Experience) must leave the account too, not come back at the next carry.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {remove} from '../../../lib/experience.js';
import {carry} from '../../../lib/store/carry.js';

const sha = body => crypto.createHash('sha256').update(body).digest('hex');

test('a removed CV source is deleted on the account and stays removed here', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-source-')), cache = path.join(dir, 'data', 'account', 'a');
  const storage = {dir, path: each => path.join(dir, each), secret: () => '', settings: () => ({}), saveSettings() {}, readText: () => '', writeText() {}};
  fs.mkdirSync(path.join(dir, 'cv', 'sources'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'cv', 'sources', 'abc123.json'), '{"id":"abc123"}');
  const account = new Map();
  const call = async (_, entity, method, args = {}) => {
    if (method === 'refresh') return true;
    if (entity !== 'files') return method === 'store' ? 's1' : null;
    if (method === 'held') return [...account].map(([name, body]) => ({name, sha256: sha(body)}));
    if (method === 'gone') return [];
    if (method === 'get') { fs.writeFileSync(args.path, account.get(args.name)); return true; }
    if (method === 'put') account.set(args.name, fs.readFileSync(args.path).subarray(args.from, args.from + args.size));
    if (method === 'delete') account.delete(args.name);
    return true;
  };
  const run = () => carry(storage, {call, cache, boards: async () => undefined, agreed: () => true});
  await run();
  assert.deepEqual([...account.keys()], ['cv/sources/abc123.json']);
  assert.equal(remove(storage, 'abc123'), true);
  await run();
  assert.deepEqual([...account.keys()], []);
  assert.equal(fs.existsSync(path.join(dir, 'cv', 'sources', 'abc123.json')), false);
});
