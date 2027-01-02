// With the SQLite store, an export (and so the weekly backup) carries the user's records as one consistent database, even while
// the live one is open in WAL mode with writes not yet checkpointed, plus the three Markdown texts; an import puts it back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import * as reset from '../../../lib/reset.js';
import * as tracker from '../../../lib/tracker-snapshot.js';
import {createStorage} from '../../../lib/storage.js';
import {tar} from '../../../lib/tar.js';

const {DatabaseSync} = createRequire(import.meta.url)('node:sqlite');
const fakeCrypto = {encrypt: v => Buffer.from(v).toString('base64'), decrypt: s => Buffer.from(s, 'base64').toString()};

function sqliteProfile() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-'));
  const dir = path.join(base, 'Jobadabra');
  createStorage(dir, fakeCrypto).saveSettings({setupDone: true, store: 'sqlite'});
  for (const name of ['profile.md', 'answers.md', 'knowledge.md']) fs.writeFileSync(path.join(dir, name), `# ${name}`);
  fs.mkdirSync(path.join(dir, 'data'), {recursive: true});
  const live = new DatabaseSync(path.join(dir, tracker.LIVE));
  live.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE applications (id TEXT, data TEXT)");
  live.exec("INSERT INTO applications VALUES ('a1', '{\"stage\":\"Applied\"}')");
  return {base, dir, live};
}

test('an export carries the records written to the WAL, not yet in the main file, and leaves no snapshot behind', async () => {
  const {base, dir, live} = sqliteProfile();
  assert.ok(fs.statSync(path.join(dir, 'data', 'tracker.sqlite-wal')).size > 0, 'the setup has unflushed writes');
  const file = path.join(base, 'export.tar.gz');
  await reset.exportTo(dir, file);
  live.close();
  const names = execFileSync(tar(), ['-tzf', file]).toString().split(/\r?\n/).map(name => name.trim());   // Windows tar ends lines with \r\n
  assert.ok(names.includes('data/tracker.snapshot.sqlite'));
  assert.ok(!names.some(name => /^data\/tracker\.sqlite/.test(name)), 'the live file and its WAL stay out');
  for (const name of ['profile.md', 'answers.md', 'knowledge.md']) assert.ok(names.includes(name), name);
  assert.ok(!fs.existsSync(path.join(dir, tracker.SNAPSHOT)));
});

test('an import makes the snapshot the tracker, with every row', async () => {
  const {base, dir, live} = sqliteProfile();
  const file = path.join(base, 'export.tar.gz');
  await reset.exportTo(dir, file);
  live.close();
  const other = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-')), 'Jobadabra');
  fs.mkdirSync(other);
  await reset.stageImport(other, file);
  const staged = `${other} (import)`;
  assert.ok(!fs.existsSync(path.join(staged, tracker.SNAPSHOT)));
  const db = new DatabaseSync(path.join(staged, tracker.LIVE));
  assert.deepEqual(db.prepare('SELECT id FROM applications').all().map(row => row.id), ['a1']);
  db.close();
});

test('without a tracker (the Notion store) an export is as before', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-'));
  const dir = path.join(base, 'Jobadabra');
  createStorage(dir, fakeCrypto).saveSettings({setupDone: true});
  assert.deepEqual(tracker.take(dir), []);   // no database: no snapshot
  const file = path.join(base, 'export.tar.gz');
  await reset.exportTo(dir, file);
  assert.ok(!execFileSync(tar(), ['-tzf', file]).toString().includes('tracker'));
});

// Guard: data — the jobs file runs in WAL too since 19 Dec 2026 (src/jobs_file.py, run_18565982e843e94a): an export packed byte by byte lost the rows still in its -wal.
test('the jobs file goes into an export as one complete copy too, and an import puts it back with every row', async () => {
  const {base, dir, live} = sqliteProfile();
  const jobs = new DatabaseSync(path.join(dir, 'data', 'jobs.sqlite'));
  jobs.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE jobs (id TEXT); INSERT INTO jobs VALUES ('j1')");
  assert.ok(fs.statSync(path.join(dir, 'data', 'jobs.sqlite-wal')).size > 0, 'the setup has unflushed writes');
  const file = path.join(base, 'export.tar.gz');
  await reset.exportTo(dir, file);
  live.close(); jobs.close();
  const names = execFileSync(tar(), ['-tzf', file]).toString().split(/\r?\n/).map(name => name.trim());
  assert.ok(names.includes('data/jobs.snapshot.sqlite'));
  assert.ok(!names.some(name => /^data\/jobs\.sqlite/.test(name)), 'the live file and its WAL stay out');
  assert.ok(!fs.existsSync(path.join(dir, 'data', 'jobs.snapshot.sqlite')));
  const other = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-')), 'Jobadabra');
  fs.mkdirSync(other);
  await reset.stageImport(other, file);
  const db = new DatabaseSync(path.join(`${other} (import)`, 'data', 'jobs.sqlite'));
  assert.deepEqual(db.prepare('SELECT id FROM jobs').all().map(row => row.id), ['j1']);
  db.close();
});

// Claude review on #4958: only the job cache may be packed as it is when SQLite cannot copy it; a tracker that cannot be copied fails the export, never ships raw.
test('an export fails when the tracker cannot be copied, and packs a job cache SQLite cannot read as it is', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-'));
  const dir = path.join(base, 'Jobadabra');
  createStorage(dir, fakeCrypto).saveSettings({setupDone: true, store: 'sqlite'});
  fs.mkdirSync(path.join(dir, 'data'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'data', 'jobs.sqlite'), 'not a database');
  assert.deepEqual(tracker.take(dir), [], 'the cache gets no snapshot');
  fs.writeFileSync(path.join(dir, tracker.LIVE), 'not a database');
  await assert.rejects(reset.exportTo(dir, path.join(base, 'export.tar.gz'), {keys: {anthropic: 'k'}}));
  assert.ok(!fs.existsSync(path.join(dir, 'manifest.json')), 'a failed export leaves no manifest behind');
  assert.ok(!fs.readdirSync(dir).some(name => /keys/.test(name)), 'nor the keys file');
});

// A computer whose data moved to our servers: what is current is its copy of the account, not the database the move left behind.
test('after a move the backup holds the account\'s copy whole, with what is still only in its WAL', async () => {
  const {base, dir, live} = sqliteProfile();
  live.close();   // the old database: nothing writes it any more
  const folder = path.join('data', 'account', '0123456789abcdef');
  fs.mkdirSync(path.join(dir, folder), {recursive: true});
  const cache = new DatabaseSync(path.join(dir, folder, 'tracker.sqlite'));
  cache.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE applications (id TEXT); INSERT INTO applications VALUES ('new1')");
  const file = path.join(base, 'export.tar.gz');
  await reset.exportTo(dir, file);
  cache.close();
  const other = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-')), 'Jobadabra');
  fs.mkdirSync(other);
  await reset.stageImport(other, file);
  const back = new DatabaseSync(path.join(`${other} (import)`, folder, 'tracker.sqlite'));
  assert.deepEqual(back.prepare('SELECT id FROM applications').all().map(row => row.id), ['new1']);
  back.close();
  assert.ok(!fs.existsSync(path.join(dir, folder, 'tracker.snapshot.sqlite')));
});
