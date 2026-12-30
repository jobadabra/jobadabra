// Guard: data — a chosen backup folder is used while it can be written, never by a test app, and the app never calls a backup safe that is lost with this computer's disk (lib/backup.js placed).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as backup from '../../../lib/backup.js';
import {createStorage} from '../../../lib/storage.js';

const HOME = '/Users/a', CLOUD = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs`;
const temp = name => fs.mkdtempSync(path.join(os.tmpdir(), `jp-${name}-`));
/** One Mac: `disks` maps a path's start to another disk; `gone` cannot be written. */
const placed = (backupFolder, {icloud = false, disks = {}, gone = [], env = {}} = {}) => backup.placed({dir: '/data/app', settings: () => ({backupFolder})}, {home: HOME, platform: 'darwin', env, argv: [],
  exists: dir => dir === CLOUD && icloud, usable: dir => !gone.includes(dir), disk: dir => Object.entries(disks).find(([start]) => dir.startsWith(start))?.[1] ?? 1});
const posix = {skip: process.platform === 'win32' ? 'paths of a Mac' : false};

test('Documents on this disk is not safe; iCloud Drive, a synced folder and another disk are', posix, () => {
  assert.deepEqual(placed(''), {dir: `${HOME}/Documents/Job Pilotto Backups`, place: 'Documents', chosen: false, missing: false, safe: false});
  assert.equal(placed('', {icloud: true}).safe, true);
  for (const dir of [`${HOME}/Library/CloudStorage/Dropbox`, `${HOME}/Dropbox`, `${HOME}/Library/CloudStorage/GoogleDrive-a@example.com/My Drive`, `${HOME}/OneDrive - Example`]) assert.equal(placed(dir).safe, true, dir);
  assert.equal(placed('/Volumes/Stick', {disks: {'/Volumes/Stick': 2}}).safe, true);
  for (const dir of [`${HOME}/Desktop`, `${HOME}/My Dropbox notes`, `${HOME}/OneDriveOld`]) assert.equal(placed(dir).safe, false, dir);
});

test('a disk that cannot be told is not called safe', posix, () => {
  const {safe} = backup.placed({dir: '/data/app', settings: () => ({backupFolder: '/odd'})}, {home: HOME, platform: 'darwin', env: {}, argv: [], exists: () => false, usable: () => true, disk: dir => (dir.startsWith('/odd') ? null : 1)});
  assert.equal(safe, false);
});

test('a chosen folder is used; one not there now falls back to the usual folder and says so', posix, () => {
  assert.deepEqual(placed('/Volumes/Stick', {disks: {'/Volumes/Stick': 2}}), {dir: '/Volumes/Stick/Job Pilotto Backups', place: 'Stick', chosen: true, missing: false, safe: true});
  assert.deepEqual(placed('/Volumes/Stick', {gone: ['/Volumes/Stick']}), {dir: `${HOME}/Documents/Job Pilotto Backups`, place: 'Documents', chosen: false, missing: true, safe: false});
  assert.equal(placed('/Volumes/Stick', {gone: ['/Volumes/Stick'], icloud: true}).place, 'iCloud Drive');
});

test('a test app never writes to the folder the person chose', posix, () => {
  assert.equal(placed('/Volumes/Stick', {env: {JOBADABRA_E2E: '1'}}).dir, path.join('/data/app', backup.TEST_FOLDER));
});

test('a folder inside the app\'s own data is refused, and one that cannot be written', () => {
  const dir = temp('place-data'), storage = {dir}, other = temp('place-other');
  fs.mkdirSync(path.join(dir, 'in'));
  assert.deepEqual([dir, path.join(dir, 'in'), other, path.join(other, 'none')].map(each => backup.refusal(storage, each)), ['inside', 'inside', '', 'unwritable']);
});

test('a new folder keeps its own last four; the backups in the earlier folder stay', async () => {
  const storage = createStorage(temp('place-app'), {encrypt: v => v, decrypt: v => v}), first = temp('place-first'), next = temp('place-next'), day = n => new Date(Date.UTC(2026, 0, n, 9, 30));
  storage.saveSettings({setupDone: true, store: 'sqlite'});
  for (let n = 1; n <= 4; n++) await backup.run(storage, {target: first, now: day(n)});
  for (let n = 5; n <= 10; n++) await backup.run(storage, {target: next, now: day(n)});
  assert.deepEqual([fs.readdirSync(first).length, fs.readdirSync(next).length], [4, backup.KEEP]);
  await backup.run(storage, {target: first, now: day(11)});
  assert.equal(fs.readdirSync(first).length, backup.KEEP, 'back in the first folder, its oldest goes');
  assert.equal(fs.readdirSync(next).length, backup.KEEP);
});

test('the folder picker: a good folder is kept, a cancel and a refused one change nothing, and the usual folder comes back', async t => {
  const before = {...process.env}, dir = temp('picker-app'), good = temp('picker-good');
  Object.assign(process.env, {JOBADABRA_E2E: '1', JOBADABRA_BACKUP_DIR: temp('picker-usual')});
  t.after(() => { for (const name of ['JOBADABRA_E2E', 'JOBADABRA_BACKUP_DIR']) if (name in before) process.env[name] = before[name]; else delete process.env[name]; });
  const {registerSystemHandlers} = await import('../../../lib/system-handlers.js');
  const storage = createStorage(dir, {encrypt: v => v, decrypt: v => v}), handlers = {}, keep = (name, fn) => { handlers[name] = fn; };
  let answer;
  registerSystemHandlers({DEMO: true, app: {}, backupNow() {}, dataJob: {}, dialog: {showOpenDialog: async () => answer}, handleImportant: keep, ipcMain: {handle: keep}, mediaAccess() {}, getResetDone() {}, restartApp() {}, shell: {}, storage, getWindow: () => null});
  const pick = async (given, options) => { answer = given; return [await handlers.backupChoose({}, options), storage.settings().backupFolder || '']; };
  assert.deepEqual(await pick({canceled: true, filePaths: []}), [{ok: false, cancelled: true}, '']);
  assert.deepEqual(await pick({canceled: false, filePaths: [dir]}), [{ok: false, why: 'inside'}, '']);
  assert.deepEqual(await pick({canceled: false, filePaths: [good]}), [{ok: true}, good]);
  assert.deepEqual(await pick({canceled: true, filePaths: []}), [{ok: false, cancelled: true}, good]);
  assert.deepEqual(await pick(null, {usual: true}), [{ok: true}, '']);
  assert.equal(typeof (await handlers.backupStatus()).safe, 'boolean');
});

test('backups from before folders could be chosen stay on the list through a folder change, and are cleaned once back there', async () => {
  const storage = createStorage(temp('place-old'), {encrypt: v => v, decrypt: v => v}), first = temp('old-first'), next = temp('old-next'), day = n => new Date(Date.UTC(2026, 0, n, 9, 30));
  storage.saveSettings({setupDone: true, store: 'sqlite'});
  for (let n = 1; n <= 4; n++) await backup.run(storage, {target: first, now: day(n)});
  const names = fs.readdirSync(first).sort();
  storage.writeText(backup.MADE_FILE, JSON.stringify({names, told: false}));   // as the version before wrote it
  for (let n = 5; n <= 9; n++) await backup.run(storage, {target: next, now: day(n)});
  assert.deepEqual(names.filter(each => !JSON.parse(storage.readText(backup.MADE_FILE)).names.includes(each)), []);
  await backup.run(storage, {target: first, now: day(10)});
  assert.equal(fs.readdirSync(first).length, backup.KEEP);
  assert.equal(fs.existsSync(`${first}/${names[0]}`), false);
});

// Why (Codex review, 30 Dec 2026): a test with a copy of a person's settings would have written to, and pruned, the folder that person chose.
test('under the test runner a chosen folder is refused like the usual one', () => {
  const chosen = temp('place-real'), storage = {dir: '/data/app', settings: () => ({backupFolder: chosen})};
  assert.throws(() => backup.placed(storage, {env: {NODE_TEST_CONTEXT: 'child-v8'}, argv: []}), /a test reached the real backup folder/);
});

// Why (Codex review, 30 Dec 2026): "Back up now", then another folder in the same minute: both files have one name, and the first was forgotten.
test('two folders backed up in the same minute: each file is known by its folder too', async () => {
  const storage = createStorage(temp('place-minute'), {encrypt: v => v, decrypt: v => v}), first = temp('minute-first'), next = temp('minute-next'), day = n => new Date(Date.UTC(2026, 0, n, 9, 30));
  storage.saveSettings({setupDone: true, store: 'sqlite'});
  await backup.run(storage, {target: first, now: day(1)});
  await backup.run(storage, {target: next, now: day(1)});
  for (let n = 2; n <= 5; n++) await backup.run(storage, {target: first, now: day(n)});
  assert.deepEqual([fs.readdirSync(first).length, fs.readdirSync(next).length], [backup.KEEP, 1]);
});
