// The weekly backup and a lost computer, as the person meets it (lib/backup.js placed and run). Real files in temporary folders; loaded by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as backup from '../lib/backup.js';
import {createStorage} from '../lib/storage.js';

// Why (owner, 30 Dec 2026): "if a user doesn't have icloud backup enabled... then what?": the only backup sat in Documents, on the disk that was lost, under a green "On".
test('journey: no iCloud: the app says the backup is lost with the Mac; on a chosen disk it outlives the Mac, and an unplugged disk is said, not skipped', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-backup-place-')), mac = path.join(root, 'mac'), stick = path.join(root, 'stick'), away = path.join(root, 'away');
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  for (const dir of [path.join(mac, 'app'), path.join(mac, 'Documents'), stick]) fs.mkdirSync(dir, {recursive: true});
  const storage = createStorage(path.join(mac, 'app'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({setupDone: true, store: 'sqlite'});
  fs.writeFileSync(path.join(mac, 'app', 'answers-kept.txt'), 'my answers');
  // A person's own install; two temporary folders stand for two disks.
  const now = () => backup.placed(storage, {home: mac, env: {}, argv: [], platform: 'darwin', exists: () => false, disk: dir => (dir.startsWith(stick) ? 2 : 1)});
  const run = day => backup.run(storage, {target: now().dir, now: new Date(Date.UTC(2026, 11, day, 9, 30))});

  assert.deepEqual([now().place, now().safe], ['Documents', false], 'the card warns');
  storage.saveSettings({backupFolder: stick});
  assert.deepEqual([now().chosen, now().safe], [true, true]);
  await run(1);

  fs.renameSync(stick, away);   // unplugged for a week
  assert.deepEqual([now().missing, now().safe, now().place], [true, false, 'Documents']);
  await run(8);
  assert.equal(fs.readdirSync(now().dir).length, 1, 'that week still has its backup');
  fs.renameSync(away, stick);
  assert.deepEqual([now().missing, now().safe], [false, true], 'plugged in again: used again, nothing to press');
  const kept = now().dir;

  fs.rmSync(mac, {recursive: true});   // the Mac is lost
  const [file] = fs.readdirSync(kept), out = path.join(root, 'new-mac');
  fs.mkdirSync(out);
  execFileSync('tar', ['-xzf', path.join(kept, file), '-C', out]);
  const found = fs.readdirSync(out, {recursive: true}).find(each => String(each).endsWith('answers-kept.txt'));
  assert.equal(fs.readFileSync(path.join(out, String(found)), 'utf8'), 'my answers');
});
