// Guard: release — a change to code an integration test runs must start that test: every repo file reached from desktop/integration/** through static and
// dynamic imports must match a path of integration.yml's pull_request trigger, or a PR changing that file never runs its own guard.
// Why (16 Dec 2026, #4804): integration.yml listed two desktop/ready-fill files by hand while the extension tests import no-submit.mjs, night-browser.mjs and
// auto-night.mjs; #4804, a fix to night-browser.mjs, ran neither "a night ends by a kill" nor any other integration test. The list is still kept by hand; this keeps it whole.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {SLOW, partOf, testFiles} from '../../../integration/part.mjs';
import {joinParts} from '../../../../tools/ci-intel/jobs/integration-intel-rows.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const rel = file => path.relative(ROOT, file).split(path.sep).join('/');

// The pull_request paths of integration.yml, as regular expressions (`**` any depth, `*` within one folder).
function triggers() {
  const text = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'integration.yml'), 'utf8');
  const block = /^ {2}pull_request:\n(?: {4}.*\n)*? {4}paths:\n((?: {6}- .*\n)+)/m.exec(text)?.[1] || '';
  return [...block.matchAll(/- '([^']+)'/g)].map(([, glob]) => new RegExp(`^${glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*')}$`));
}

// Every relative import a source names: `from '…'`, a bare `import '…'`, `import('…')`, `require('…')`.
const imports = text => [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)].map(([, spec]) => spec);

function reached() {
  const seen = new Set(), todo = [];
  const walk = dir => { for (const entry of fs.readdirSync(dir, {withFileTypes: true})) { const full = path.join(dir, entry.name); if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); } else if (/\.(m?js|cjs)$/.test(entry.name)) todo.push(full); } };
  walk(path.join(ROOT, 'desktop', 'integration'));
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file) || !fs.existsSync(file) || rel(file).startsWith('..') || file.includes(`${path.sep}node_modules${path.sep}`)) continue;
    seen.add(file);
    for (const spec of imports(fs.readFileSync(file, 'utf8'))) {
      const target = path.resolve(path.dirname(file), spec);
      const found = [target, `${target}.js`, `${target}.mjs`, path.join(target, 'index.js')].find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
      if (found) todo.push(found);
    }
  }
  return [...seen].map(rel);
}

test('every file an integration test reaches is in integration.yml\'s paths, so changing it runs the integration tests', () => {
  const patterns = triggers();
  assert.ok(patterns.length > 10, 'integration.yml\'s pull_request paths were read');
  const files = reached();
  assert.ok(files.includes('desktop/ready-fill/night-browser.mjs'), 'the walk reaches the nights\' code through no-submit-night-end.test.mjs');
  // Only files in git: a staged copy (desktop/shared, built from app-core/src and shared/ by the app's staging script) changes only through its tracked sources, which are listed.
  const tracked = new Set(execFileSync('git', ['ls-files'], {cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}).split('\n'));
  const missed = files.filter(file => tracked.has(file) && !patterns.some(pattern => pattern.test(file)));
  assert.deepEqual(missed, [], 'add each to integration.yml\'s pull_request paths');
});

// Why (21 Dec 2026, Codex review on #5060): four .test.mjs files lay in integration/app, whose job runs *.test.js only, so they never ran on CI and a break they hold would have shipped green.
test('every integration test has the name its folder\'s CI job runs', () => {
  const ran = {app: /\.test\.js$/, extension: /\.test\.mjs$/}, text = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'integration.yml'), 'utf8');
  assert.ok(text.includes('integration/app/*.test.js') && text.includes('integration/extension/*.test.mjs'), 'integration.yml still runs these names');
  const never = Object.entries(ran).flatMap(([folder, name]) => fs.readdirSync(path.join(ROOT, 'desktop', 'integration', folder)).filter(file => /\.test\.[a-z]+$/.test(file) && !name.test(file)).map(file => `${folder}/${file}`));
  assert.deepEqual(never, [], 'no job runs these: rename or move each');
});

// Why (21 Dec 2026): the extension job is two parts; a file in no part would never run and its break would ship green.
test('every extension test runs in exactly one part of its CI job, and the page adds the parts up', () => {
  const text = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'integration.yml'), 'utf8'), parts = /name: extension \$\{\{ matrix\.part \}\}\/(\d+)[\s\S]*?part: \[([\d, ]+)\]/.exec(text);
  const count = Number(parts[1]), numbers = parts[2].split(',').map(Number);
  assert.deepEqual(numbers, Array.from({length: count}, (_, at) => at + 1));
  assert.ok(text.includes(`integration/part.mjs \${{ matrix.part }}/${count}`), 'the job runs its own part');
  const files = testFiles();
  assert.deepEqual(numbers.flatMap(number => partOf(`${number}/${count}`, files)).sort(), [...files].sort());
  assert.deepEqual(Object.keys(SLOW).filter(name => !files.includes(`${name}.test.mjs`)), [], 'a renamed file keeps its seconds in part.mjs');
  assert.throws(() => partOf('1/2', []), /no test file/);
  const one = {layer: 'extension', platform: 'linux', ms: 5, tests: [{name: 'a'}]}, two = {...one, ms: 9, tests: [{name: 'b'}]}, app = {...one, layer: 'app'};
  assert.deepEqual(joinParts([one, app, two]), [{...one, ms: 9, tests: [{name: 'a'}, {name: 'b'}]}, app]);
});
