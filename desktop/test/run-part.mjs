// Runs one part of a desktop test run, for the two-part Windows job: `node test/run-part.mjs 1/2 <list.json>` from desktop/ (tools/check.py --part writes the list: test files, or the globs `npm test` uses).
// Why (owner, 21 Dec 2026: "Why windows tests are so slow? Should we split them into 2 also ?"): Windows starts a process per test file, about 0.8 s each on the 4-core runner (runs 50792399287 and
// 50794624320: 1,000 files, 380-460 s of tests, the same again in starts). So the parts are cut by measured seconds plus that cost, and the slowest file starts first (node's own command sorts by name).
import fs from 'node:fs';
import {run} from 'node:test';
import {pathToFileURL} from 'node:url';
import {parseShard, weighedSlices} from '../e2e/lib/replay-shard.mjs';
import byFile from './reporter-by-file.mjs';

// What one test file costs beside its tests (its own node process), and the tests' seconds of a file not listed below.
export const START = 0.8, REST = 0.2;
// Seconds of the files of 4 s and more on the Windows runner (runs 50792399287, 50794624320, 50795927839, 21 Dec 2026). A wrong number only makes the parts less equal.
export const SLOW = {
  'test/tooling/ci/e2e-reliability-check.test.js': 43, 'test/unit/main/one-place-searches.test.js': 25, 'test/unit/main/strategy-keep.test.js': 23,
  'test/tooling/ci/web-tests-reached-run.test.js': 19, 'test/journeys-checked-jobs.js': 12, 'test/unit/main/desktop-ai-writes.test.js': 10, 'test/tooling/ci/lanes-check.test.js': 9,
  'test/unit/main/details-review.test.js': 9, 'test/unit/main/telegram-sqlite.test.js': 8, 'test/guards/privacy/private-file.test.js': 7,
  'test/unit/main/details-eligibility-autosave.test.js': 7, 'test/guards/data/archive.test.js': 6, 'test/guards/safety/person-wins.test.js': 6, 'test/unit/cv/cv-inplace-run.test.js': 6,
  'test/unit/ready-fill/auto-night.test.js': 6, 'test/unit/ready-fill/ready-fill.test.js': 6, 'test/guards/data/reset.test.js': 5, 'test/journeys-mail-no-answer.js': 5,
  'test/tooling/ci/feedback-ai.test.js': 5, 'test/unit/main/ready-batch-store.test.js': 5, 'test/unit/main/rename-guard.test.js': 5, 'test/unit/main/survey-move.test.js': 5,
  'test/guards/safety/own-file-kept.test.js': 4, 'test/unit/cv/cv-inplace.test.js': 4, 'test/unit/main/desktop-ai-writes-review.test.js': 4, 'test/unit/main/pipeline-run.test.js': 4,
  'test/unit/main/profile-auto-routing.test.js': 4, 'test/unit/main/visits-run.test.js': 4};

export const costOf = file => START + (SLOW[file] ?? REST);

/** Every file the patterns name, "/" on every platform. Throws on a path that is not there: a picked file that went missing must not leave a part green (a glob may name none, as with `node --test`). */
export function filesOf(patterns, cwd = process.cwd()) {
  const files = patterns.flatMap(pattern => {
    const found = fs.globSync(pattern, {cwd});
    if (!found.length && !/[*?{]/.test(pattern)) throw new Error(`test part: no file for "${pattern}"`);
    return found.map(file => file.replaceAll('\\', '/'));
  });
  return [...new Set(files)];
}

/** The files of part "i/n", the slowest first. Every file is in exactly one part. Throws on a wrong or empty part. */
export function partOf(spec, files) {
  const part = parseShard(spec);
  if (!part) throw new Error('test part: which part? (1/2)');
  const owner = weighedSlices(Object.fromEntries(files.map(file => [file, costOf(file)])), part.count);
  const own = files.filter(file => owner[file] === part.index).sort((a, b) => costOf(b) - costOf(a) || a.localeCompare(b));
  if (!own.length) throw new Error(`test part "${spec}": no test file`);
  return own;
}

/** Runs `files` of `cwd` in this order, as `npm test` does (a process a file, node's number at a time, the no-live-site import, the by-file reporter). A failed test or a file that cannot load: exit code 1. */
export function runFiles(files, {cwd = process.cwd(), imports = ['./test/no-live-site.mjs'], out = process.stdout} = {}) {
  const stream = run({files, cwd, concurrency: true, execArgv: imports.flatMap(file => ['--import', file])});
  stream.on('test:fail', data => { if (!data.todo) process.exitCode = 1; });
  stream.compose(byFile).pipe(out);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [spec, list] = process.argv.slice(2), all = filesOf(JSON.parse(fs.readFileSync(list, 'utf8'))), own = partOf(spec, all);
  console.log(`test part ${spec}: ${own.length} of ${all.length} files`);
  process.argv.splice(1, Infinity, ...own);   // the reporter counts the files of its progress line from the command line
  runFiles(own);
}
