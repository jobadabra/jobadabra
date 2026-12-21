// The app is called Jobadabra. Its data folder is ~/Library/Application Support/Jobadabra (%APPDATA%\Jobadabra); installs made before the rename
// have it under "Job Pilotto" and are moved at first start (migrateDataFolder). The Keychain item that seals the tokens is "Jobadabra Safe Storage" on macOS;
// an install sealed under "Job Pilotto Safe Storage" is moved by lib/keychain-migration.js (Why (3 Nov 2026, owner): "It still points to Job PIlotto keychain/secrests...
// It shuold be Jobadabra." — chosen: "Yes, with a migration"; it replaces the 25 Oct 2026 rule that kept the old name because a plain rename leaves every token unreadable).
// Guarded by test/guards/data/app-identity.test.js and test/unit/main/keychain-migration.test.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {keychainSealing, lockName, sealingName} from './keychain-migration.js';

export const LEGACY_NAME = 'Job Pilotto';   // the data folder before the rename, and the old Keychain item's name (kept as a backup, never changed)
export const DATA_NAME = 'Jobadabra';

// Every folder that is "the app's real data", new name first. A guard that keeps tests, twins and captures off the real folder lists all of them;
// built with the platform's own separators (CI ran the Mac case on Windows: backslashes).
export const realDataFolders = (home = os.homedir(), platform = process.platform, env = process.env) => [DATA_NAME, LEGACY_NAME].map(name => (platform === 'win32'
  ? path.win32.join(env.APPDATA || path.win32.join(home, 'AppData', 'Roaming'), name)
  : path.posix.join(home, 'Library', 'Application Support', name)));

// The same on every OS: a guard that must refuse the real folder wherever a test names it (a CI run on Windows still names the Mac-style path).
export const everyRealDataFolder = (home = os.homedir(), env = process.env) => [...new Set(['darwin', 'win32'].flatMap(platform => realDataFolders(home, platform, env)))];

// What only a person's use of the app writes. Anything else in a data folder is Chromium's (caches, GPU data, locks, written into the default userData folder
// before any of our code runs: a packaged Jobadabra gets a "Jobadabra" folder at launch) or what a start makes by itself (empty config/ and data/, a fresh
// settings.json, an EXTENSION_TOKEN in secrets.json, an empty tracker.sqlite). So a start that was never set up does not count as data (25 Oct 2026: the owner's dev
// app took such a folder for his data, never moved the real one and opened at the setup). Files named in storage.js.
const DATA_FILES = ['data/jobs.sqlite', 'profile.md', 'answers.md', 'cv.pdf', 'cv'];
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
const modified = file => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };
export function userDataTime(dir) {
  const settings = readJson(path.join(dir, 'settings.json')), secrets = readJson(path.join(dir, 'secrets.json'));
  const files = DATA_FILES.map(rel => path.join(dir, rel)).filter(file => modified(file));
  if (settings.setupDone) files.push(path.join(dir, 'settings.json'));
  // "__keychain" (lib/keychain-migration.js) is written at every start, so like EXTENSION_TOKEN it is not a person's data.
  if (Object.keys(secrets).some(name => name !== 'EXTENSION_TOKEN' && !name.startsWith('__'))) files.push(path.join(dir, 'secrets.json'));
  return files.length ? Math.max(...files.map(modified)) : 0;   // 0: no data; else when it was last written
}

// An install from before the rename: the data folder moves to its new name, in one rename (atomic on one volume: it is whole in one place or the other).
// -> the folder to use. If the move fails (a file held open on Windows, a Store package's private folder) the old folder is used as it is and the
// move is tried again at the next start; nothing is copied or deleted.
//  - the new folder has no data of a person (userDataTime): it is renamed aside ("Jobadabra.leftover-<time>", never deleted), then the old one moves in.
//    A crash between the two renames leaves no new folder: the next start only moves.
//  - both have data: nothing moves; the one written last is used and the choice is logged (the other stays whole for the person to look at).
export function migrateDataFolder(appData, {log = () => {}, store = false, now = () => Date.now()} = {}) {
  const current = path.join(appData, DATA_NAME), legacy = path.join(appData, LEGACY_NAME);
  const exists = dir => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };
  if (!exists(legacy)) return current;
  const legacyTime = userDataTime(legacy) || (modified(path.join(legacy, 'settings.json')) ? 1 : 0);   // a half-done setup in the old folder still moves
  const currentTime = exists(current) ? userDataTime(current) : 0;
  if (currentTime && legacyTime) {
    const use = currentTime >= legacyTime ? current : legacy;
    log(`BOTH ${DATA_NAME} and ${LEGACY_NAME} hold data; nothing moved, using the one written last: ${path.basename(use)}`);
    return use;
  }
  if (currentTime) return current;   // only the new one has data (the old is a leftover of a setup that was never used)
  // The Microsoft Store build (MSIX) sees an older installer's folder through the package's file virtualization: a rename there would take it out from under
  // that install and keep it only in the package's private cache (8c's msix spike, 25 Oct 2026). So the Store build never moves a folder it did not create.
  if (store && (legacyTime || !exists(current))) { log(`Store build: using the existing ${LEGACY_NAME} data folder as it is`); return legacy; }
  if (!legacyTime && exists(current)) return current;   // nothing of a person in either: the new one
  try {
    if (exists(current)) {
      const aside = `${current}.leftover-${now()}`;
      fs.renameSync(current, aside);
      log(`the ${DATA_NAME} folder held only Chromium files, no data: set aside as ${path.basename(aside)}`);
    }
    fs.renameSync(legacy, current);
    log(`moved the data folder ${LEGACY_NAME} -> ${DATA_NAME}`);
    return current;
  } catch (error) {
    log(`could not move the data folder (${error.code || error.message}); using ${LEGACY_NAME} for now`);
    return exists(legacy) ? legacy : current;
  }
}

/**
 * Call before anything reads userData. `userDataOverride`: a folder set by a test or demo (it wins, and the real folder is not touched at all, nor the new Keychain item).
 * Electron takes the Keychain item's name ("<app name> Safe Storage") from the app's name when the main script has loaded, before `ready` (electron_browser_main_parts.cc PostCreateMainMessageLoop).
 *  - macOS, a real start: lib/keychain-migration.js picks the item (chooseName, while main.js loads) and moves an install sealed under the old one (at ready, before the storage exists).
 *  - a test or demo folder, Windows (DPAPI: the key has no name) and Linux (not shipped): the old name, but a twin's clone of a moved folder takes the item that sealed it.
 * @returns {{sealer, chooseName: Function, ready: Promise}} sealer: what storage.js seals with; chooseName(): call once, after a pending Reset or Import was applied and before main.js ends;
 *   ready: the moment the app may start (never, in a copy that ends to start again on the old item)
 */
// TODO(AI): move Linux's libsecret item "Job Pilotto Safe Storage" the same way if Linux ever ships (3 Nov 2026).
export function keepLegacyIdentity({app, safeStorage, displayName = 'Jobadabra', userDataOverride = '', log, store = !!process.windowsStore, platform = process.platform, exec, isFirstCopy = () => true, ready = null, argv, restart}) {
  app.setName(LEGACY_NAME);
  if (!userDataOverride) app.setPath('userData', migrateDataFolder(app.getPath('appData'), {log, store}));
  const names = {legacy: LEGACY_NAME, current: DATA_NAME}, mac = platform === 'darwin';
  const keychain = mac && !userDataOverride ? keychainSealing({app, safeStorage, names, log, exec, argv, restart}) : null;
  const chooseName = () => { if (keychain) keychain.chooseName(); else if (mac) app.setName(sealingName(userDataOverride, names)); };
  const started = (ready || app.whenReady()).then(() => {   // the Keychain may ask the person here and block the app until they answer (lib/helper-ready.js)
    const goes = !keychain ? (lockName(safeStorage), true) : !isFirstCopy() || keychain.atReady();   // a second copy quits at once: no prompt, no rewrite
    app.setName(displayName);
    return goes ? undefined : new Promise(() => {});
  });
  return {sealer: keychain ? keychain.sealer : safeStorage, chooseName, ready: started};
}

/** Inspect only the inactive legacy sibling. Never follow links or read file contents. */
export async function olderFolder(root, active) {
  if (active !== path.join(root, DATA_NAME)) return null;
  const folder = path.join(root, LEGACY_NAME);
  try {
    const stat = await fs.promises.lstat(folder);
    if (!stat.isDirectory() || !(await fs.promises.lstat(active)).isDirectory()) return null;
    let bytes = 0;
    const pending = [folder];
    while (pending.length) {
      const dir = pending.pop();
      for (const name of await fs.promises.readdir(dir)) {
        const file = path.join(dir, name), entry = await fs.promises.lstat(file);
        if (entry.isDirectory()) pending.push(file);
        else if (entry.isFile()) bytes += entry.size;
      }
    }
    return {name: LEGACY_NAME, mb: Math.ceil(bytes / 1048576), id: [stat.dev, stat.ino, stat.birthtimeMs].join('-')};
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}
