// Windows gives a program at most 32,767 characters of command line, and a store call's arguments go there (lib/store/engine.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {carry} from '../../../lib/store/carry.js';

test('with a used folder of files, no call to the store is longer than a Windows command line', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-many-')), cache = path.join(dir, 'data', 'account', 'a');
  const storage = {dir, path: each => path.join(dir, each), secret: () => '', settings: () => ({}), saveSettings() {}, readText: () => '', writeText() {}};
  fs.mkdirSync(path.join(dir, 'apply-runs'));
  for (let n = 0; n < 900; n++) fs.writeFileSync(path.join(dir, 'apply-runs', `run-${String(n).padStart(6, '0')}-answers.json`), `{"n": ${n}}`);
  let longest = 0;
  const call = async (_, entity, method, args = {}) => {
    longest = Math.max(longest, JSON.stringify(args).length);
    if (method === 'refresh') return true;
    return method === 'held' || method === 'gone' ? [] : null;
  };
  await carry(storage, {call, cache, boards: async () => undefined, agreed: () => false});
  assert.ok(longest > 0 && longest < 32_767, `${longest} characters`);
});
