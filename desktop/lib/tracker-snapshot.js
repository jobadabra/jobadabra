// A consistent copy of data/tracker.sqlite (the SQLite store's records, a user's only copy) and of data/jobs.sqlite (the job cache) for an export or backup.
// The live file runs in WAL mode while the app and the engine write it, so copying it and its -wal file byte by byte can give a broken
// database; SQLite's own VACUUM INTO writes one complete file instead. Only a copy is made here: the schema stays the engine's
// (src/stores/sqlite.py). Guarded by desktop/test/unit/main/tracker-snapshot.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

export const LIVE = path.join('data', 'tracker.sqlite');
export const SNAPSHOT = path.join('data', 'tracker.snapshot.sqlite');
// Why (19 Dec 2026, run_18565982e843e94a): the jobs file runs in WAL too (src/jobs_file.py), so it is copied the same way: [live, snapshot] of each.
// The third: a cache, rebuilt by the next search, may be packed as it is when SQLite cannot copy it; the tracker never (the user's only copy: the export fails instead).
const FILES = [[LIVE, SNAPSHOT, false], [path.join('data', 'jobs.sqlite'), path.join('data', 'jobs.snapshot.sqlite'), true]];
// Why (3 Jan 2027): on our servers the records are this computer's copy of the account (data/account/<id>/, src/stores/server.py), in WAL too, and it was packed as the live file.
// A cache as well: the account has it, so one SQLite cannot copy is packed as it is.
const accounts = dir => {
  try {
    return fs.readdirSync(path.join(dir, 'data', 'account')).sort().map(id => [path.join('data', 'account', id, 'tracker.sqlite'), path.join('data', 'account', id, 'tracker.snapshot.sqlite'), true]);
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
};
const all = dir => [...FILES, ...accounts(dir)];
const liveOf = copy => copy.replace('.snapshot.sqlite', '.sqlite');
const asTar = name => name.split(path.sep).join('/');
/** What an export leaves out in place of the snapshots `take` made (tar --exclude patterns, relative to the data folder): each live file and its -wal and -shm. */
export const liveFiles = made => made.flatMap(copy => ['', '-wal', '-shm'].map(end => asTar(liveOf(copy)) + end));
// The tracker's, for callers that read only the tracker.
export const LIVE_FILES = liveFiles([SNAPSHOT]);

const sqlite = () => createRequire(import.meta.url)('node:sqlite');  // loaded only when there is a tracker

/** -> the snapshots made, relative to dir (the tracker's and the jobs file's, those that exist; [] when neither). The caller removes them after use.
 * A job cache SQLite cannot read gets no snapshot and is packed as it is; a tracker that cannot be copied throws (Claude review on #4958). */
export function take(dir) {
  return all(dir).filter(([live]) => fs.existsSync(path.join(dir, live))).map(([live, snapshot, cache]) => {
    const copy = path.join(dir, snapshot);
    fs.rmSync(copy, {force: true});
    try {
      const db = new (sqlite().DatabaseSync)(path.join(dir, live));
      try { db.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`); } finally { db.close(); }
      return snapshot;
    } catch (error) {
      fs.rmSync(copy, {force: true});
      if (!cache) throw error;
      return null;
    }
  }).filter(Boolean);
}

// After an export is unpacked: its snapshot becomes the tracker.
export function restore(dir) {
  let restored = false;
  for (const [live, snapshot] of all(dir)) {
    const copy = path.join(dir, snapshot);
    if (!fs.existsSync(copy)) continue;
    for (const name of liveFiles([snapshot])) fs.rmSync(path.join(dir, name), {force: true});   // an old -wal would be replayed onto the copy
    fs.renameSync(copy, path.join(dir, live));
    restored = true;
  }
  return restored;
}
