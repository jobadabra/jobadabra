// Guard: data — a save that changes nothing leaves sessions.json as it is, so a move's comparison of it can come out equal.
// Why (2 Jan 2027, the owner's move): every save stamped a new `savedAt` on every record, so the file differed with nothing changed, and the move stopped at its last comparison.
// Loaded by unit/main/journeys.test.js. Everyone here is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as terminals from '../lib/terminals.js';
import {flushPending, timing} from '../lib/private-file.js';
import {writeSessions} from '../lib/sessions-file.js';

test('a form waits for the person and the app saves again: sessions.json stays byte for byte; a real change is written', context => {
  context.mock.timers.enable({apis: ['Date'], now: Date.parse('2027-01-02T09:00:00Z')});
  terminals._reset();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-quiet-save-')), 'sessions.json');
  terminals.persist(file);
  terminals.startForm({id: 'kept', url: 'https://jobs.example.test/kept', title: 'SRE', company: 'Acme'});
  terminals.saveNow();
  const first = fs.readFileSync(file, 'utf8');
  context.mock.timers.tick(1000);   // later, so a new stamp would differ
  terminals.saveNow();
  assert.equal(fs.readFileSync(file, 'utf8'), first);
  terminals.setAccount('kept', 'created');
  terminals.saveNow();
  assert.notEqual(fs.readFileSync(file, 'utf8'), first);
  terminals._reset();
});

const record = (id, more) => ({id, status: 'done', savedAt: new Date().toISOString(), ...more});
const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-quiet-save-')), 'sessions.json');

test('while a session runs the saved time stays fresh: a restart reads it as when the session stopped', context => {
  context.mock.timers.enable({apis: ['Date'], now: Date.parse('2027-01-02T09:00:00Z')});
  const file = tempFile();
  writeSessions(file, [record('running', {status: 'running'})]);
  const first = fs.readFileSync(file, 'utf8');
  context.mock.timers.tick(1000);
  writeSessions(file, [record('running', {status: 'running'})]);
  assert.notEqual(fs.readFileSync(file, 'utf8'), first);
});

test('a save still waiting for a held file is replaced by a newer one that matches the disk, so it never brings a removed session back', context => {
  const file = tempFile(), platform = process.platform, rename = fs.renameSync, tries = timing.briefTries;
  writeSessions(file, []);
  Object.defineProperty(process, 'platform', {value: 'win32'});
  timing.briefTries = 1;
  context.after(() => { Object.defineProperty(process, 'platform', {value: platform}); timing.briefTries = tries; });
  const held = context.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('held'), {code: 'EPERM'}); });
  writeSessions(file, [record('removed')]);   // waits: the file is held
  writeSessions(file, []);                    // removed again, and the disk already says so
  held.mock.restore();
  assert.equal(fs.renameSync, rename);
  flushPending();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});
