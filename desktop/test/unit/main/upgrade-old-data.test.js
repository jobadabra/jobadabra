// Guard: data — a person who updates keeps their jobs, Profile, saved answers, CVs, filled forms and run history, and a second start changes nothing.
// The folder in test/fixtures/upgrade-0.9.114/ was written by desktop-v0.9.114's own code (stores, cv.js, kept-forms.js) and dumped as text: folder.json is its files,
// tracker.sql its database. Fictional person. It is what that version left, so it is never edited to match today's code.
// What a start does with it is driven through today's modules, not the whole app: the installed app over a real old release is upgrade-data.yml (weekly).
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, mock, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {addMissingCv} from '../../../lib/cv-catch-up.js';
import {keptFormsFor} from '../../../lib/kept-forms.js';
import '../../../lib/learn-later.js';   // wires where a kept form's own answers go at the first start, as the app's start does
import {createStorage} from '../../../lib/storage.js';
import * as engine from '../../../lib/store/engine.js';
import {jobFiles} from '../../../lib/store/files.js';
import * as sqliteStore from '../../../lib/store/sqlite.js';
import * as waiting from '../../../lib/waiting-answers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../../../..');
const fixture = path.join(here, '../../fixtures/upgrade-0.9.114');
const python = process.env.JOBADABRA_CHECK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-upgrade-'));
after(() => fs.rmSync(dir, {recursive: true, force: true}));
// The fixture's dates are fixed, and a kept form lasts 30 days and a listed run 14: the start is played a week after they were written, whenever the test runs.
mock.timers.enable({apis: ['Date'], now: Date.parse('2026-12-31T12:00:00Z')});

const env = {...process.env, JOBADABRA_STORE: 'sqlite', JOBADABRA_DATA_DIR: path.join(dir, 'data'), JOBADABRA_CONFIG_DIR: path.join(dir, 'config'), JOBADABRA_FOLLOW_APP: '0',
  JOBADABRA_PROFILE_FILE: path.join(dir, 'profile.md'), JOBADABRA_ANSWERS_FILE: path.join(dir, 'answers.md'), PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8'};
for (const name of ['NOTION_TOKEN', 'GITHUB_RUN_ID', 'GITHUB_EVENT_NAME', 'ANTHROPIC_API_KEY']) delete env[name];

const run = async (_, args) => { const done = spawnSync(python, ['-m', ...args], {cwd: root, env, encoding: 'utf8'}); return {code: done.status, stdout: done.stdout}; };
const call = (storage, entity, method, kwargs) => engine.call(storage, entity, method, kwargs, {run});

const old = JSON.parse(fs.readFileSync(path.join(fixture, 'folder.json'), 'utf8'));
function lay() {
  for (const [name, text] of Object.entries(old)) {
    const file = path.join(dir, ...name.split('/'));
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, text);
  }
  fs.mkdirSync(path.join(dir, 'data'), {recursive: true});
  const loaded = spawnSync(python, ['-c', 'import sqlite3,sys\nc=sqlite3.connect(sys.argv[1])\nc.executescript(sys.stdin.read())\nc.commit()\nc.close()', path.join(dir, 'data', 'tracker.sqlite')],
    {input: fs.readFileSync(path.join(fixture, 'tracker.sql'), 'utf8'), encoding: 'utf8', env});
  assert.equal(loaded.status, 0, loaded.stderr);
}

/** What one start does with the person's data, then everything it can show of it. */
async function start() {
  const storage = createStorage(dir, {encrypt: value => value, decrypt: value => value});
  const store = sqliteStore.open(storage, {call});
  const forms = keptFormsFor(storage);
  forms.sweep();
  forms.handAll();
  const jobs = await call(storage, 'applications', 'list');
  const withCv = jobs.find(job => job.company === 'Acme');   // its tailored CV never reached it
  await addMissingCv(storage, withCv.id, withCv.url, await jobFiles(storage, withCv.id, {call}), {call});
  return {
    jobs: jobs.map(job => [job.company, job.title, job.stage]).sort(),
    matches: (await call(storage, 'matches', 'list')).map(job => [job.company, job.title]),
    runs: (await store.runs.list()).map(row => ({ok: row.ok, lost: row.lost})),
    files: (await jobFiles(storage, withCv.id, {call})).map(file => file.name),
    form: forms.read('s1')?.answers.map(each => [each.label, each.answer.value]),
    waiting: waiting.list(storage).map(each => [each.label, each.value]),
    texts: ['profile.md', 'answers.md'].map(name => storage.readText(name)),
    settings: (({setupDone, store: kept}) => ({setupDone, store: kept}))(storage.settings()),   // a start adds keys of its own; these two stay
  };
}

test('today\'s code opens the data folder 0.9.114 left: nothing is lost, and a second start changes nothing', async () => {
  lay();
  const first = await start();
  assert.deepEqual(first.jobs, [['Acme', 'Nurse | Night shifts?', 'Applied'], ['Kestrel', 'Charge nurse', 'Saved']]);
  assert.deepEqual(first.matches, [['Borealis', 'Ward nurse']]);
  assert.equal(first.runs.length, 1, 'the run left "running" is still listed');
  assert.equal(first.runs[0].lost, true, 'and says it did not finish');
  assert.equal(first.files.length, 1, 'the CV whose job title no Windows file can be named after is now on its job');
  assert.match(first.files[0], /^CV · [^|?]+\.pdf$/);
  assert.deepEqual(first.form, [['First name', 'Nora'], ['Which shifts can you work?', 'Nights and weekends'], ['When can you start?', 'Mar']]);
  // The person's own answers, even a half-typed one, only wait for the check: what we filled does not, and the saved answers are as they were.
  assert.deepEqual(first.waiting, [['Which shifts can you work?', 'Nights and weekends'], ['When can you start?', 'Mar']]);
  assert.deepEqual(first.texts, [old['profile.md'], old['answers.md']]);
  assert.deepEqual(first.settings, JSON.parse(old['settings.json']));
  assert.deepEqual(await start(), first);
});
