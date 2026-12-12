// Guard: release — a beta package under the normal name, or over the store's limits, is refused or misleads the people who find it.
// The Chrome Web Store package (tools/store-zip.mjs): no "key", the stamped version, every file the manifest names, and nothing from outside extension/.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {build, storeManifest} from '../../../../tools/store-zip.mjs';

test('storeManifest drops the key and takes the version', () => {
  assert.deepEqual(storeManifest({name: 'x', version: '0.9', key: 'abc'}, '0.9.5'), {name: 'x', version: '0.9.5'});
});

test('the beta item\'s manifest says it is the beta, within the store\'s limits, and changes nothing else', () => {
  const repo = JSON.parse(fs.readFileSync(new URL('../../../../extension/manifest.json', import.meta.url), 'utf8'));
  const {name, description, ...beta} = storeManifest(repo, '0.9.5', {beta: true}), {name: normal, description: usual, ...store} = storeManifest(repo, '0.9.5');
  assert.deepEqual(beta, store, 'the same permissions, files and version as the normal package');
  assert.equal(name, 'Jobadabra BETA');
  assert.match(description, /^THIS EXTENSION IS FOR BETA TESTING/);   // Google's wording for a test version beside the real one
  assert.ok(description.length <= 132, `the store takes 132 characters, this has ${description.length}`);
  assert.equal(normal, 'Jobadabra');
  assert.equal(usual, '__MSG_description__');
});

test('the zip has the manifest without a key, with the version, and the files it points at', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-zip-test-'));
  const out = path.join(dir, 'ext.zip'), unpacked = path.join(dir, 'unzipped');
  build(out, {version: '0.9.7'});
  execFileSync('python3', ['-I', '-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', out, unpacked]);
  const manifest = JSON.parse(fs.readFileSync(path.join(unpacked, 'manifest.json'), 'utf8'));
  assert.equal('key' in manifest, false);
  assert.equal(manifest.version, '0.9.7');
  for (const file of [manifest.background.service_worker, manifest.action.default_popup, manifest.options_page, ...Object.values(manifest.icons)]) {
    assert.ok(fs.existsSync(path.join(unpacked, file)), `${file} is in the zip`);
  }
  fs.rmSync(dir, {recursive: true, force: true});
});
