// Guard: data — a test app never writes to, or deletes from, the person's real backups folder, and a backup that is there counts as made (lib/backup.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as backup from '../../../lib/backup.js';
import {FLAG, PREFIX} from '../../../lib/demo.js';
import {exported} from '../../../lib/reset.js';
import {saveCopy} from '../../../lib/profile-move.js';
import {openStore} from '../../../lib/store/index.js';
import {createStorage} from '../../../lib/storage.js';

const temp = name => fs.mkdtempSync(path.join(os.tmpdir(), `jp-${name}-`));
const storageIn = (dir = temp('backup-data')) => { const storage = createStorage(dir, {encrypt: v => v, decrypt: v => v}); storage.saveSettings({setupDone: true, store: 'sqlite'}); return storage; };
const day = n => new Date(Date.UTC(2026, 0, n, 9, 30));
const asked = (env, {argv = [], dir = '/data/app'} = {}) => backup.folder('/Users/a', () => true, {env, platform: 'darwin', argv, dir});
const REAL = /com~apple~CloudDocs|Documents/;

// Why (13 Dec 2026, owner's Mac): practice, cloud-test and twin apps wrote 83 backups of made-up people into the owner's iCloud folder; only a run with two e2e variables was kept out.
for (const [kind, env, options] of [
  ['an e2e or practice app', {JOBADABRA_E2E: '1'}],
  ['a cloud test', {JOBADABRA_E2E: '1', JOBADABRA_CLOUD_TEST: 'staging'}],
  ['the live-test twin', {JOBADABRA_TWIN: '1'}],
  ['the demo', {JOBADABRA_DEMO: '1'}],
  ['a smoke run', {JOBADABRA_SMOKE: '/tmp/shot.png'}],
  ['a CI run', {CI: 'true'}],
  ['any app on a data folder of its own', {JOBADABRA_USER_DATA: '/tmp/other'}],
  ['"Look around" inside a person\'s install', {}, {argv: ['app', `${FLAG}=${path.join(os.tmpdir(), `${PREFIX}look`)}`]}],
]) test(`the real backups folder is never used by ${kind}`, () => {
  const own = asked(env, options);
  assert.doesNotMatch(own, REAL);
  assert.equal(own, path.join('/data/app', backup.TEST_FOLDER), 'its backups stay in its own data folder');
  assert.equal(asked({...env, JOBADABRA_BACKUP_DIR: '/tmp/b'}, options), '/tmp/b', 'a folder it was given is used');
  assert.throws(() => asked(env, {...options, dir: ''}), /no backup folder of its own/, 'no data folder known: refused, never the real one');
});

test('a person\'s own install keeps the real folder, and a test\'s folder name does not move it', () => {
  assert.match(asked({}), REAL);
  assert.match(asked({JOBADABRA_BACKUP_DIR: '/tmp/b'}), REAL);
});

test('a test app\'s backups and the list of files written are not packed into the next backup', () => {
  const storage = storageIn();
  fs.mkdirSync(path.join(storage.dir, backup.TEST_FOLDER));
  storage.writeText(backup.MADE_FILE, '[]');
  assert.deepEqual(exported(storage.dir).filter(name => [backup.TEST_FOLDER, backup.MADE_FILE].includes(name)), []);
});

/** A folder that takes files but refuses to be listed, as macOS does without the person's permission. */
const unlistable = t => {
  const target = temp('backup-target');
  fs.chmodSync(target, 0o300);
  t.after(() => fs.chmodSync(target, 0o700));
  assert.throws(() => fs.readdirSync(target), /EACCES|EPERM/);
  return target;
};
const posix = {skip: process.platform === 'win32' ? 'Windows has no write-only folder' : process.getuid?.() === 0 ? 'root lists every folder' : false};

// Why (13 Dec 2026, owner's Mac): the file was written, listing the folder failed, so nothing was saved as done: every start wrote another 300 MB and said "backup failed".
test('a backup in a folder that cannot be listed counts as made, and the next start writes none', posix, async t => {
  const storage = storageIn(), target = unlistable(t);
  const {file} = await backup.run(storage, {target, now: day(1)});
  assert.ok(fs.existsSync(file));
  assert.equal(storage.settings().lastBackupFile, file);
  assert.equal(backup.due(storage.settings(), day(2).getTime()), false);
  for (let n = 2; n <= 6; n++) await backup.run(storage, {target, now: day(n)});
  fs.chmodSync(target, 0o700);
  assert.equal(fs.readdirSync(target).length, backup.KEEP, 'older ones of this install go, by the names it kept');
});

test('a change to Your details goes on when the backups folder cannot be listed', posix, async t => {
  const storage = storageIn(), target = unlistable(t);
  await openStore(storage).page('answers').write('## Common questions\n| Question | Answer |\n|---|---|\n| Notice period | 3 months |\n');
  const copy = await saveCopy(storage, {now: day(1), run: (from, options) => backup.run(from, {...options, target})});
  assert.ok(fs.existsSync(copy.file));
});

test('only this install\'s own files are removed: another computer\'s or person\'s backups in the same folder stay', async () => {
  const storage = storageIn(), target = temp('backup-shared');
  const others = ['2020-01-01 10.00', '2020-01-02 10.00', '2020-01-03 10.00', '2020-01-04 10.00', '2020-01-05 10.00'].map(at => `Job Pilotto backup ${at}.tar.gz`);
  for (const name of others) fs.writeFileSync(path.join(target, name), 'another install');
  for (let n = 1; n <= 6; n++) await backup.run(storage, {target, now: day(n)});
  const left = fs.readdirSync(target);
  assert.deepEqual(others.filter(name => !left.includes(name)), []);
  assert.equal(left.length, others.length + backup.KEEP);
});

test('a copied data folder (a twin, an import on another computer) removes nothing of the install it came from', async () => {
  const storage = storageIn(), target = temp('backup-first');
  for (let n = 1; n <= 4; n++) await backup.run(storage, {target, now: day(n)});
  const copy = storageIn();
  copy.saveSettings(storage.settings());   // what a clone and an export carry
  for (let n = 5; n <= 9; n++) await backup.run(copy, {target, now: day(n)});
  assert.equal(fs.readdirSync(target).length, 4 + backup.KEEP);
});

test('an old backup that cannot be removed is said once, and tried again the next time', async () => {
  const storage = storageIn(), target = temp('backup-stuck'), said = [];
  const stuck = () => { throw Object.assign(new Error('EPERM: operation not permitted'), {code: 'EPERM'}); };
  for (let n = 1; n <= 7; n++) await backup.run(storage, {target, now: day(n), remove: stuck, log: (...line) => said.push(line)});
  assert.equal(said.length, 1, JSON.stringify(said));
  assert.doesNotMatch(JSON.stringify(said), new RegExp(path.basename(target)), 'no path in the log');
  await backup.run(storage, {target, now: day(8)});
  assert.equal(fs.readdirSync(target).length, backup.KEEP);
});

test('a whole copied folder, the list of files included, keeps its own backups apart and removes none of the first install\'s', async () => {
  const storage = storageIn(), target = temp('backup-first'), own = temp('backup-copy');
  for (let n = 1; n <= 4; n++) await backup.run(storage, {target, now: day(n)});
  const copy = storageIn();
  copy.saveSettings(storage.settings());
  copy.writeText(backup.MADE_FILE, storage.readText(backup.MADE_FILE));
  for (let n = 5; n <= 10; n++) await backup.run(copy, {target: own, now: day(n)});
  assert.deepEqual([fs.readdirSync(target).length, fs.readdirSync(own).length], [4, backup.KEEP]);
});

test('a backup whose list could not be saved still counts as made', async () => {
  const storage = storageIn(), said = [];
  storage.writeText = () => { throw Object.assign(new Error('ENOSPC: no space left'), {code: 'ENOSPC'}); };
  const {file} = await backup.run(storage, {target: temp('backup-full'), now: day(1), log: (...line) => said.push(line)});
  assert.equal(storage.settings().lastBackupFile, file);
  assert.equal(said.length, 1);
});

test('an install with many older backups and no list yet removes none of them, also where the folder can be listed', async () => {
  const storage = storageIn(), target = temp('backup-older');
  const older = Array.from({length: 121}, (_, n) => `Job Pilotto backup 2025-${String(1 + n % 12).padStart(2, '0')}-${String(1 + n % 28).padStart(2, '0')} ${String(n % 24).padStart(2, '0')}.${String(n % 60).padStart(2, '0')}.tar.gz`);
  for (const name of older) fs.writeFileSync(path.join(target, name), 'older');
  assert.equal(fs.readdirSync(target).length, 121);
  const {file, removed} = await backup.run(storage, {target, now: day(1)});
  const left = fs.readdirSync(target);
  assert.deepEqual([removed, older.filter(name => !left.includes(name)), left.length, left.includes(path.basename(file))], [[], [], 122, true]);
});
