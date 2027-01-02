// Writing sessions.json (lib/terminals.js): only when something in it changed, and never fewer records without keeping the file as it was.
import fs from 'node:fs';
import {log as appLog} from './log.js';
import {savePending, writePrivate} from './private-file.js';

// A record that leaves this file leaves the app: the list is the app's only copy of a session (its transcript and
// statistics live elsewhere, but "which sessions do I have" does not). So when a save would write *fewer* records
// than the file already holds, the file as it stands is kept beside it as sessions.json.previous first — a session
// that disappears (a removal, a reconciler, or a quit that saved an empty list over a hand-written record: 1 Oct
// 2026, twice) can always be read back. Written by hand or by an older build, an unreadable file is left alone.
function keepPrevious(file, next) {
  try {
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(onDisk) || onDisk.length <= next.length) return;
    fs.copyFileSync(file, `${file}.previous`);
    appLog('sessions', `kept ${onDisk.length} record(s) as sessions.json.previous before writing ${next.length}`,
      {ids: onDisk.map(record => record.id).filter(Boolean)});
  } catch { /* no file, or not ours: nothing to keep */ }
}
// Why (2 Jan 2027, the owner's move): `savedAt` is new at every save, so the file changed with nothing changed, about every 30 s, and a move's comparison of it never came out equal.
// Not so while a session runs (a restart reads `savedAt` as when it stopped), nor while a save waits for a held file (it would write older records over these).
function unchanged(file, next) {
  if (savePending(file) || next.some(record => record.status === 'running')) return false;
  const bare = records => JSON.stringify(records.map(({savedAt, ...record}) => record));
  try { return bare(JSON.parse(fs.readFileSync(file, 'utf8'))) === bare(next); } catch { return false; }
}
/** Writes the records. Output can hold form answers: written whole or not at all (lib/private-file.js). */
export function writeSessions(file, next) {
  if (unchanged(file, next)) return;
  keepPrevious(file, next);
  writePrivate(file, JSON.stringify(next));
}
