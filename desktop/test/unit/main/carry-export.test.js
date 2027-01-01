// Guard: privacy. What the account's carrying set aside or kept beside a file may hold what was since deleted: no export or weekly backup takes it (lib/reset.js).
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {exportTo} from '../../../lib/reset.js';

test('an export holds neither the set-aside folder nor a kept copy, at any depth', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-out-')), file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-out-to-')), 'made.tar.gz');
  for (const name of ['cv.pdf', 'account-removed/cv.pdf', 'cv.pdf.before-account', 'cover-letter/letter.md', 'cover-letter/letter.md.0a1b2c3d.before-account']) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true});
    fs.writeFileSync(path.join(dir, name), 'made up');
  }
  await exportTo(dir, file);
  const held = execFileSync('tar', ['-tzf', path.basename(file)], {cwd: path.dirname(file), encoding: 'utf8'}).split('\n').map(each => each.replace(/^\.\//, '').trim()).filter(Boolean);
  assert.ok(held.includes('cv.pdf') && held.includes('cover-letter/letter.md'), held.join());
  assert.deepEqual(held.filter(each => /account-removed|before-account/.test(each)), []);
});
