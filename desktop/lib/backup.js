// Automatic backup of what lives on this Mac (call recordings, tailored CVs, the CV, settings, job cache, and with the SQLite store
// the user's whole record: data/tracker.sqlite and profile.md/answers.md/knowledge.md, their only copy): once a week an export
// (lib/reset.js, never the keys) goes to iCloud Drive (Mac) or OneDrive's Documents (Windows) when it's set up, else Documents. The last KEEP backups of this install are kept.
// Guards: test/guards/data/backup-folder.test.js, test/guards/data/files.test.js, integration/store/data-roundtrip.test.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as reset from './reset.js';
import {folderFrom} from './demo.js';
import {log as appLog} from './log.js';

export const EVERY_MS = 7 * 24 * 3600 * 1000;
export const KEEP = 4;
const PREFIX = 'Job Pilotto backup ';   // existing backups keep this name (how they are found and pruned); renamed with the data folder, later

const REAL_NAME = 'Job Pilotto Backups';
export const TEST_FOLDER = 'test-backups';   // inside the data folder of a run that is not a person's own install; never exported (lib/reset.js LEFT_OUT)
export const MADE_FILE = 'backups-made.json';   // {names, told}: the backups this install wrote and not yet removed. A file, not a setting: a clone and an export carry the settings to another install, which must not remove these

// Why (13 Dec 2026, owner's Mac): the twin, practice and cloud-test apps backed up made-up people into the owner's iCloud folder, where pruning could have pushed out the real ones; only a run with two e2e variables was kept out.
/** True only for the app a person uses on their own data folder: not a test, twin, demo ("Look around" too), smoke or CI run, and no data folder named from outside. */
export const isPersonal = (env = process.env, argv = process.argv) => !['JOBADABRA_E2E', 'JOBADABRA_TWIN', 'JOBADABRA_DEMO', 'JOBADABRA_SMOKE', 'JOBADABRA_USER_DATA', 'CI'].some(name => env[name]) && !folderFrom(argv);

// Cloud folders are found by looking, never by a user name: iCloud Drive on a Mac, OneDrive's Documents (its "backed up" Documents folder) on Windows.
/** The backups folder. A run that is not a person's own gets the one it names (JOBADABRA_BACKUP_DIR), else one inside `dir`, its data folder; the real one never. */
export function folder(home = os.homedir(), exists = fs.existsSync, {env = process.env, platform = process.platform, argv = process.argv, dir = ''} = {}) {
  // Why (#2340, 28 Oct 2026; names renamed 1 Nov 2026): a unit test that called the Your details move without its own copy target reached this Mac's iCloud backup folder (macOS
  // refused it). Under the test runner (node --test marks its processes) the real folder is refused, so the next caller that omits a target fails at once.
  if (env.NODE_TEST_CONTEXT && !env.JOBADABRA_E2E) throw new Error('a test reached the real backup folder: pass a target (or the move a copy)');
  if (!isPersonal(env, argv)) {
    if (env.JOBADABRA_BACKUP_DIR) return env.JOBADABRA_BACKUP_DIR;
    if (!dir) throw new Error('a test app has no backup folder of its own: pass its data folder');
    return path.join(dir, TEST_FOLDER);
  }
  const join = platform === 'win32' ? path.win32.join : path.posix.join;   // by the platform asked about, so a test can ask about either from any host
  const icloud = join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  const oneDrive = [env.OneDriveConsumer, env.OneDrive, env.OneDriveCommercial].filter(Boolean).map(root => join(root, 'Documents')).find(dir => exists(dir));
  const base = platform === 'darwin' && exists(icloud) ? icloud : platform === 'win32' && oneDrive ? oneDrive : join(home, 'Documents');
  return join(base, REAL_NAME);
}

// -> the place's name as the card shows it
export function place(dir) {
  return /CloudDocs/.test(dir) ? 'iCloud Drive' : /OneDrive/i.test(dir) ? 'OneDrive' : 'Documents';
}

export function due(settings, now = Date.now()) {
  return !settings.lastBackupAt || now - Date.parse(settings.lastBackupAt) >= EVERY_MS;
}

/** Removes this install's older backups by the names it kept (never by listing the folder: macOS may refuse that, and it holds other computers' backups too). -> the names removed. */
function prune(storage, target, name, {remove, log}) {
  const made = (() => { try { return JSON.parse(storage.readText(MADE_FILE)); } catch { return {}; } })();
  const names = [...(made.names || []).filter(each => each !== name), name].sort();
  const removed = [], old = names.slice(0, Math.max(0, names.length - KEEP));
  let refused = '';
  for (const each of old) try { remove(path.join(target, each)); removed.push(each); } catch (error) { refused = error.code || 'error'; }   // the code only: the message holds the person's path
  if (refused && !made.told) log('data', 'old backups stay: this computer does not let the app remove them', {left: old.length - removed.length, error: refused});
  const list = JSON.stringify({names: names.filter(each => !removed.includes(each)), told: !!refused});   // told goes back to false once removing works: a later refusal is a new problem
  try { storage.writeText(MADE_FILE, list); } catch (error) { log('data', 'the list of backups was not saved', {error: error.code || 'error'}); }   // the backup itself is there
  return removed;
}

// Why (13 Dec 2026, owner's Mac): macOS let the app write here but not list the folder; the listing came before "done" was saved, so each start wrote another 300 MB, and every change of Your details that copies first stopped.
/** Writes one backup; it counts as made once the file is there, whatever becomes of the older ones. -> {file, removed: [older backups deleted]} */
export async function run(storage, {target = folder(undefined, undefined, {dir: storage.dir}), version = '', now = new Date(), onProgress, signal, remove = file => fs.rmSync(file, {force: true}), log = appLog} = {}) {
  fs.mkdirSync(target, {recursive: true});
  const name = `${PREFIX}${now.toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}.tar.gz`, file = path.join(target, name);
  await reset.exportTo(storage.dir, file, {version, onProgress, signal}, now);
  storage.saveSettings({lastBackupAt: now.toISOString(), lastBackupFile: file});
  return {file, removed: prune(storage, target, name, {remove, log})};
}
