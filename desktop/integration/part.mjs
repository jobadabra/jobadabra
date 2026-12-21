// Runs one part of the extension's integration tests, for CI's matrix: `node desktop/integration/part.mjs 1/2` (from desktop/e2e, integration.yml); the results go to $RUNNER_TEMP/integration-results.json.
// Why (owner, 21 Dec 2026: "let's split PR extension check/tests into 2"): the job took 8 min, 7:23 of it these tests. Every file is in exactly one part, and a new file needs no entry anywhere.
// Why-changed (owner, 21 Dec 2026: "3m26s vs 5m5s ... So the split was not equal"): cut by file size and started by node's own runner, which sorts by name, the slowest file (152 s) began last and ran
// almost alone. Now the parts are cut by measured seconds and the slowest file starts first.
import fs from 'node:fs';
import path from 'node:path';
import {run} from 'node:test';
import {spec} from 'node:test/reporters';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseShard, weighedSlices} from '../e2e/lib/replay-shard.mjs';
import results from './results-reporter.mjs';

const FOLDER = fileURLToPath(new URL('./extension/', import.meta.url));
// Seconds of the files of 20 s and more, measured on run 50788574747 (21 Dec 2026); every other file counts as REST, their mean. A wrong number only makes the parts less equal.
const REST = 10;
export const SLOW = {'triage-read-apply-moves': 153, 'combo-click': 107, 'fill-overlay': 73, 'fill-overlay-early-reload': 68, 'linkedin-messages-read': 64, 'refused-file-never-sent': 55, 'person-press-told': 51,
  'held-agreement-tick': 45, 'extension-form-shapes': 43, 'upload-slot': 36, 'applying-report': 35, 'visits-auto': 35, 'continue-is-no-send': 29, 'hidden-browser-restart': 29, 'quit-popup-keys': 29,
  'auto-night-press': 26, 'fill-overlay-run': 24, 'own-popup-keys': 22, 'posting-form-frame': 21};
const secondsOf = name => SLOW[name.replace(/\.test\.mjs$/, '')] ?? REST;

/** The test files of part "i/n" ("" is every file), the slowest first. Throws on a wrong part or an empty one, so a job never runs nothing and stays green. */
export function partOf(spec_, names) {
  const part = parseShard(spec_), sorted = [...names].sort((a, b) => secondsOf(b) - secondsOf(a) || a.localeCompare(b));
  const owner = part ? weighedSlices(Object.fromEntries(names.map(name => [name, secondsOf(name)])), part.count) : null, own = part ? sorted.filter(name => owner[name] === part.index) : sorted;
  if (!own.length) throw new Error(`integration part "${spec_}": no test file`);
  return own;
}

/** The names of the folder's test files. */
export const testFiles = (folder = FOLDER) => fs.readdirSync(folder).filter(name => name.endsWith('.test.mjs'));

/** Runs `names` of `folder` in this order, as `node --test` does (its number of files at a time, its limit of 180 s a test). A failed test, or a file that cannot run, makes the exit code 1. */
export function runFiles(names, folder, out) {
  const stdout = pathToFileURL(fileURLToPath(new URL('../e2e/test/stdout-to-stderr.mjs', import.meta.url))).href;
  const stream = run({files: names.map(name => path.join(folder, name)), concurrency: true, execArgv: ['--import', stdout, '--test-timeout=180000']});
  stream.on('test:fail', data => { if (!data.todo) process.exitCode = 1; });
  stream.compose(results).pipe(fs.createWriteStream(out));
  stream.compose(spec).pipe(process.stdout);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runFiles(partOf(process.argv[2] || '', testFiles()), FOLDER, path.join(process.env.RUNNER_TEMP, 'integration-results.json'));
