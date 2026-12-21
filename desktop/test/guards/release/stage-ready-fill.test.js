// Guard: release — a ready-fill module the app loads from the packaged Resources/pilot folder is staged; one that is not fails every read of its screen in the installed app only.
// Why (21 Dec 2026, Codex on #5083): form-answers.mjs worked from the repository and was missing from the staged list, so the new review could not load answers in a build.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const staged = [...fs.readFileSync(path.join(desktop, 'scripts', ['stage', 'mjs'].join('.')   /* read only, never run */), 'utf8').match(/for \(const file of \[([^\]]*)\]\) copy\(`desktop\/ready-fill/)[1].matchAll(/'([^']+)'/g)].map(one => one[1]);

test('every ready-fill module the main process loads by name is in the staged list', () => {
  const used = new Set();
  for (const file of fs.readdirSync(path.join(desktop, 'lib')).filter(name => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(desktop, 'lib', file), 'utf8');
    for (const [, name] of source.matchAll(/path\.join\(ROOT, 'desktop', 'ready-fill', '([\w.-]+\.mjs)'\)/g)) used.add(name);
    if (/path\.join\(ROOT, 'desktop', 'ready-fill', name\)/.test(source)) for (const [, name] of source.matchAll(/\bmodule\('([\w.-]+\.mjs)'\)/g)) used.add(name);
  }
  assert.ok(used.has('form-answers.mjs') && used.has('live.mjs'), 'the scan sees the modules the review loads');
  assert.deepEqual([...used].filter(name => !staged.includes(name)), []);
});
