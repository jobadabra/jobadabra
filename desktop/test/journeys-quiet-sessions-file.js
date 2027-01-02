// Guard: data — a save that changes nothing leaves sessions.json as it is, so a move's comparison of it can come out equal.
// Why (2 Jan 2027, the owner's move): every save stamped a new `savedAt` on every record, so the file differed with nothing changed, and the move stopped at its last comparison.
// Loaded by unit/main/journeys.test.js. Everyone here is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as terminals from '../lib/terminals.js';

test('a form waits for the person and the app saves again: sessions.json stays byte for byte; a real change is written', () => {
  terminals._reset();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-quiet-save-')), 'sessions.json');
  terminals.persist(file);
  terminals.startForm({id: 'kept', url: 'https://jobs.example.test/kept', title: 'SRE', company: 'Acme'});
  terminals.saveNow();
  const first = fs.readFileSync(file, 'utf8');
  const until = Date.now() + 5;
  while (Date.now() < until);   // another millisecond, so a new stamp would differ
  terminals.saveNow();
  assert.equal(fs.readFileSync(file, 'utf8'), first);
  terminals.setAccount('kept', 'created');
  terminals.saveNow();
  assert.notEqual(fs.readFileSync(file, 'utf8'), first);
  terminals._reset();
});
