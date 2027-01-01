// After the data moved to our servers the Profile is in the account's cache (lib/store/server.js), not in the app folder's profile.md.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {cacheFolder} from '../../../lib/store/server.js';
import {profileTexts} from '../../../lib/strategy-settings.js';

test('on the account, the Profile the app works with is the account\'s', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-moved-'));
  const storage = {dir, path: name => path.join(dir, name), secret: name => (name === 'JOBADABRA_DEVICE_ACCOUNT' ? 'acc-1' : ''), settings: () => ({store: 'server'}),
    readText: name => { try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch { return ''; } }};
  const texts = path.join(cacheFolder(storage, 'acc-1'), 'texts');
  fs.mkdirSync(texts, {recursive: true});
  fs.writeFileSync(path.join(texts, 'profile.md'), 'Made-up carpenter, ten years.');
  assert.equal((await profileTexts(storage)).profile, 'Made-up carpenter, ten years.');
});
