// One part of the extension's integration tests, for CI's matrix: `node desktop/integration/part.mjs 1/2` prints that part's test files, one per line, relative to desktop/e2e (integration.yml).
// Why (owner, 21 Dec 2026: "let's split PR extension check/tests into 2"): the job took 8 min, 7:23 of it these tests. Cut by file size, largest first into the lighter part: 519 s and 549 s of
// tests on run 50786040802, where node's own --test-shard gave 396 and 698. Every file is in exactly one part, and a new file needs no entry anywhere.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseShard, weighedSlices} from '../e2e/lib/replay-shard.mjs';

const FOLDER = fileURLToPath(new URL('./extension/', import.meta.url));

/** The names of the test files of part "i/n" ("" is every file). Throws on a wrong part or an empty one, so a job never runs nothing and stays green. */
export function partOf(spec, sizes) {
  const part = parseShard(spec), names = Object.keys(sizes).sort();
  const owner = part ? weighedSlices(sizes, part.count) : null, own = part ? names.filter(name => owner[name] === part.index) : names;
  if (!own.length) throw new Error(`integration part "${spec}": no test file`);
  return own;
}

/** {file name: bytes} of the folder's test files. */
export const sizesOf = (folder = FOLDER) => Object.fromEntries(fs.readdirSync(folder).filter(name => name.endsWith('.test.mjs')).map(name => [name, fs.statSync(path.join(folder, name)).size]));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(partOf(process.argv[2] || '', sizesOf()).map(name => `../integration/extension/${name}`).join('\n'));
