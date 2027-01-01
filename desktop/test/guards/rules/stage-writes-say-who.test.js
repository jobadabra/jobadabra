// Guard: data — every write of a job's stage or status from the window says whether a person or a run did it: on the account's store the
// person's change wins, so a new write left unsaid would lose the person's choice or let a run overwrite it (src/stores/server.py by_person).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../lib');
// file -> who writes a stage or status there. A new entry is a decision: 'person' passes {person: true}, 'run' never does.
const WRITES = {'apply-readiness.js': 'run', 'pipeline-commands.js': 'run', 'store/telegram-store.js': 'person'};
const WRITE = /['"](?:applications|matches)['"], ['"](?:set_stage|set_status|update|create|upsert)['"], \{[^\n]*\b(?:stage|status)\b[^\n]*/g;

test('each stage or status write through the store says who made it', () => {
  const found = {};
  for (const name of fs.readdirSync(lib, {recursive: true})) {
    if (!String(name).endsWith('.js')) continue;
    for (const line of fs.readFileSync(path.join(lib, String(name)), 'utf8').match(WRITE) || []) {
      found[String(name).replaceAll('\\', '/')] = /person: true/.test(line) ? 'person' : 'run';
    }
  }
  assert.deepEqual(found, WRITES);
});
