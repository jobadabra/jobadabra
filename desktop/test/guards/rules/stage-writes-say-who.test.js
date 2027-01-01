// Guard: data — every way the window writes a job's stage or status says whether a person or a run did it: on the account's store the person's
// change wins, so a write left unsaid would lose the person's choice, or let a run overwrite it (src/stores/base.py by_person). It reads the two
// ways there are, each written on one line: a store call, and an engine command.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../lib');
const files = fs.readdirSync(lib, {recursive: true}).map(name => String(name).replaceAll('\\', '/')).filter(name => name.endsWith('.js')).sort();
const lines = pattern => files.flatMap(name => (fs.readFileSync(path.join(lib, name), 'utf8').match(pattern) || []).map(line => [name, line]));

// Every record write through the store, in order, and who makes it. A new one is a decision: 'person' passes {person: true}, 'run' never does.
const CALLS = ['apply-readiness.js run', 'apply-readiness.js run', 'background-apply-store.js run', 'lift-limit.js run', 'pipeline-commands.js run', 'store/telegram-store.js person'];
const CALL = /['"](?:applications|matches)['"], ['"](?:set_stage|set_status|update|create|upsert)['"].*/g;

// The engine commands that write a stage. Each passes `...mine(by)`: the person's only when its caller says so.
const COMMANDS = ['not-submitted', 'event', 'status', 'unapply', 'undo-dismiss', 'unsave'];
const COMMAND = /['"]src\.(?:desktop['"], ['"](?:status|unapply|not-submitted|undo-dismiss|unsave)|notion\.ledger['"], ['"]event)['"].*/g;

test('each record write through the store says who made it', () => {
  assert.deepEqual(lines(CALL).map(([name, line]) => `${name} ${/person: true/.test(line) ? 'person' : 'run'}`), CALLS);
});

test('each engine command that writes a stage passes on who asked', () => {
  const found = lines(COMMAND);
  assert.deepEqual(found.map(([, line]) => line.match(/, ['"]([a-z-]+)['"]/)[1]).sort(), [...COMMANDS].sort());
  assert.deepEqual(found.filter(([, line]) => !line.includes('...mine(by)')), []);
});
