// Guard: release — the two-part Windows job runs every picked file in exactly one part, and a failing or unloadable file turns its part red; without it a test can drop out of CI unseen.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {filesOf, partOf} from '../../run-part.mjs';

const DESKTOP = fileURLToPath(new URL('../../../', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'));

test('the two parts of npm test\'s own files are together all of them, no file twice', () => {
  const globs = pkg.scripts.test.split('&&').at(-1).split(/\s+/).filter(word => /^"?test\//.test(word)).map(word => word.replaceAll('"', ''));
  const all = filesOf(globs, DESKTOP), one = partOf('1/2', all), two = partOf('2/2', all);
  assert.ok(all.length > 500, `${all.length} files`);
  assert.deepEqual([...one, ...two].sort(), [...all].sort());
  assert.equal(new Set([...one, ...two]).size, one.length + two.length);
});

test('a measured slow file starts first; a pattern that names no file throws', () => {
  const own = partOf('1/1', ['test/a.test.js', 'test/unit/main/one-place-searches.test.js']);
  assert.equal(own[0], 'test/unit/main/one-place-searches.test.js');
  assert.throws(() => filesOf(['test/gone.test.js'], DESKTOP), /no file/);
  assert.throws(() => partOf('2/2', ['test/a.test.js']), /no test file/);
});

// The real command in a folder of its own: its exit code is the job's result.
function runPart(files) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'run-part-'));
  fs.mkdirSync(path.join(folder, 'test'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(folder, 'test', name), body);
  fs.writeFileSync(path.join(folder, 'test/no-live-site.mjs'), 'globalThis.noLiveSite = true;');
  fs.writeFileSync(path.join(folder, 'list.json'), JSON.stringify(Object.keys(files).map(name => `test/${name}`)));
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT;   // inside node --test a nested run() is skipped
  const done = spawnSync(process.execPath, [path.join(DESKTOP, 'test/run-part.mjs'), '1/1', 'list.json'], {cwd: folder, env, encoding: 'utf8', timeout: 60000});
  fs.rmSync(folder, {recursive: true, force: true});
  return done;
}
// Passes only with the no-live-site import loaded in its own process, as under `npm test`.
const PASSES = "require('node:test').test('ok', () => require('node:assert').equal(globalThis.noLiveSite, true));\n";

test('green when every file passes; red on a failing test and on a file that cannot load, with the file named', () => {
  const green = runPart({'a.test.js': PASSES, 'b.test.js': PASSES});
  assert.equal(green.status, 0, green.stdout + green.stderr);
  assert.match(green.stdout, /2 files, 2 tests, 2 passed/);
  for (const bad of ["require('node:test').test('no', () => { throw new Error('x'); });\n", "require('./not-there.js');\n"]) {
    const red = runPart({'a.test.js': PASSES, 'bad.test.js': bad});
    assert.equal(red.status, 1, red.stdout + red.stderr);
    assert.match(red.stdout, /FAILED {2}test.bad\.test\.js/);
  }
});
