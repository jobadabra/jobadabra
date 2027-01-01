// A refresh that did not reach the account answers false, it does not throw (src/stores/server.py Sync.refresh): the carry must then compare nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {localFiles} from '../../../lib/store/carried-files.js';
import {carry} from '../../../lib/store/carry.js';

test('with the account not reached and nothing read of it, the CV stays where it is', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-carry-')), cache = path.join(dir, 'data', 'account', 'a');
  const storage = {dir, path: name => path.join(dir, name), secret: () => '', settings: () => ({}), saveSettings() {}, readText: () => '', writeText() {}};
  fs.writeFileSync(path.join(dir, 'cv.pdf'), 'made-up CV');
  const carried = Object.fromEntries([...localFiles(dir).files].map(([name, file]) => [name, file.sig]));
  assert.deepEqual(Object.keys(carried), ['cv.pdf']);
  fs.mkdirSync(cache, {recursive: true});
  fs.writeFileSync(path.join(cache, 'carried.json'), JSON.stringify({files: carried}));
  // The cache was emptied (a reload that could not read, or the account begun anew) and the site cannot be reached.
  const call = async (_, entity, method) => (method === 'refresh' ? false : entity === 'files' ? [] : null);
  await carry(storage, {call, cache, boards: async () => undefined, agreed: () => true});
  assert.equal(fs.existsSync(path.join(dir, 'cv.pdf')), true);
});
