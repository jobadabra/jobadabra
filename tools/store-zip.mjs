// Builds the Chrome Web Store package of the extension: a copy of extension/ without the manifest's "key" (the store refuses it and signs with its own), stamped with the build version, zipped. Usage: node tools/store-zip.mjs [--beta] <out.zip>; --beta: the package of the store's beta item (its own name and description, the same code). Guard: desktop/test/tooling/release/store-zip.test.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {forBuild} from '../desktop/scripts/extension-stamp.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Why (12 Dec 2026, owner's go on a beta listing): Google allows a test version beside the real one only when it says so, in these words. At most 132 characters, the store's limit.
const BETA = {name: 'Jobadabra BETA', description: 'THIS EXTENSION IS FOR BETA TESTING. Fills job applications with the beta of the Jobadabra app. Most people want "Jobadabra".'};

// The manifest the store gets: the repo's, with the stamped version and no "key"; beta: the beta item's name and description. Pure.
export function storeManifest(manifest, version, {beta = false} = {}) {
  const {key, ...rest} = manifest;
  return {...rest, ...(beta ? BETA : {}), version};
}

/** Zips the repo's extension/ for the store into `out` (replaced if there). version: the build's stamped one unless given; beta: the beta item's package. -> {out: the full path, version}; throws when a file or the zip cannot be written. */
export function build(out, {repo = REPO, version = forBuild({repo}), beta = false} = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'store-zip-'));
  const copy = path.join(work, 'extension');
  fs.cpSync(path.join(repo, 'extension'), copy, {recursive: true, filter: file => !/(^|[\\/])(README\.md|\.DS_Store)$/.test(file)});
  const file = path.join(copy, 'manifest.json');
  fs.writeFileSync(file, JSON.stringify(storeManifest(JSON.parse(fs.readFileSync(file, 'utf8')), version, {beta}), null, 2) + '\n');
  const target = path.resolve(out);
  fs.rmSync(target, {force: true});
  execFileSync('python3', ['-I', '-c', 'import shutil,sys; shutil.make_archive(sys.argv[1][:-4], "zip", sys.argv[2])', target, copy]);
  fs.rmSync(work, {recursive: true, force: true});
  return {out: target, version};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), beta = args.includes('--beta'), [target, ...extra] = args.filter(arg => arg !== '--beta');
  if (!target?.endsWith('.zip') || extra.length) { console.error('usage: node tools/store-zip.mjs [--beta] <out.zip>'); process.exit(2); }
  const {out, version} = build(target, {beta});
  console.log(`${beta ? 'beta ' : ''}store zip ${out} version ${version}`);
}
