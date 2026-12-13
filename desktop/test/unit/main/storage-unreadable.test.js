// A saved secret this computer can no longer decrypt counts as missing instead of breaking every start (lib/storage.js; Windows e2e, 6 Oct 2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {logTo} from '../../../lib/log.js';
import {logText} from '../../log-text.mjs';

test('an undecryptable secret reads as empty, shows as not set, is named, and a new value clears it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-secrets-'));
  let broken = false;
  const crypto = {encrypt: value => `sealed:${value}`, decrypt: sealed => { if (broken) throw new Error('Error while decrypting the ciphertext'); return sealed.slice(7); }};
  const storage = createStorage(dir, crypto);
  storage.setSecret('ANTHROPIC_API_KEY', 'sk-test');
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), 'sk-test');
  broken = true;   // the key that sealed it is gone
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), '');
  assert.equal(storage.secretsPresent().ANTHROPIC_API_KEY, false);
  assert.deepEqual(storage.unreadableSecrets(), ['ANTHROPIC_API_KEY']);
  broken = false;
  storage.setSecret('ANTHROPIC_API_KEY', 'sk-new');
  assert.deepEqual(storage.unreadableSecrets(), []);
  assert.equal(storage.secret('ANTHROPIC_API_KEY'), 'sk-new');
});

// Why (14 Dec 2026, owner: "If logs are missing, add logs"): his app moved to Built-in AI on 8 Dec and the log had no line about it.
test('a settings save that changes the AI writes one log line, from and to; any other save writes none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-changed-'));
  logTo(dir);
  const storage = createStorage(path.join(dir, 'app'), {encrypt: x => x, decrypt: x => x});
  storage.saveSettings({aiEngine: 'cli'});
  storage.saveSettings({aiFallback: true});
  storage.saveSettings({aiFree: true, aiEngine: 'api'});
  const lines = logText(path.join(dir, 'app.log')).split('\n').filter(line => line.includes('the AI changed'));
  assert.deepEqual(lines.map(line => line.slice(line.indexOf('{'))), ['{"from":"none","to":"cli"}', '{"from":"cli","to":"built-in"}']);
});
