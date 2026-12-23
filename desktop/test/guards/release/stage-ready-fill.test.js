// Guard: release — a ready-fill module the app loads from the packaged Resources/pilot folder is staged; one that is not fails every read of its screen in the installed app only.
// Why (21 Dec 2026, Codex on #5083): form-answers.mjs worked from the repository and was missing from the staged list, so the new review could not load answers in a build.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const stage = fs.readFileSync(path.join(desktop, 'scripts', ['stage', 'mjs'].join('.')   /* read only, never run */), 'utf8');
const staged = [...stage.match(/for \(const file of \[([^\]]*)\]\) copy\(`desktop\/ready-fill/)[1].matchAll(/'([^']+)'/g)].map(one => one[1]);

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

// Why (23 Dec 2026, main red after #5329): live.mjs began to import live-fields.mjs and page-fields.mjs, which were not staged: Watch live and Send failed in every built app, and worked from the repository.
const repo = path.join(desktop, '..');
const folders = [...stage.match(/for \(const item of \[([^\]]*)\]\) copy\(item/)[1].matchAll(/'([^']+)'/g)].map(one => one[1]);
const walk = file => (fs.statSync(file).isDirectory() ? fs.readdirSync(file).filter(name => name !== 'node_modules').flatMap(name => walk(path.join(file, name))) : [file]);
const slashed = file => file.split(path.sep).join('/');
const RELATIVE = /(?:^\s*(?:import|export)\s[^'"]*?from\s+|^\s*import\s+|\bimport\()['"](\.{1,2}\/[^'"]+)['"]/gm;   // import … from, export … from, import './x', import('./x')
/** The files `file` (repository path) loads by a relative import, as repository paths. */
const importsOf = file => [...fs.readFileSync(path.join(repo, file), 'utf8').matchAll(RELATIVE)].map(([, to]) => path.posix.join(path.posix.dirname(file), to));

test('every file a staged module imports is staged too, at every level', () => {
  const held = new Set([...folders.flatMap(item => walk(path.join(repo, item))).map(file => slashed(path.relative(repo, file))), ...staged.map(name => `desktop/ready-fill/${name}`)]);
  // tools/ is left out: the app injects its two browser scripts as text (lib/twin.js, src/ai/apply_run.py), which cannot import, and never loads the rest (ours, for the repository).
  const modules = [...held].filter(file => /\.(m?js|cjs)$/.test(file) && !/^tools\//.test(file));
  assert.ok(modules.length > 100 && modules.includes('desktop/ready-fill/live.mjs'), `only ${modules.length} modules read: this test would test little`);
  assert.deepEqual(modules.flatMap(file => importsOf(file).filter(to => !held.has(to)).map(to => `${file} → ${to}`)), [], 'imported by a staged file, but the staging script does not copy it');
});
