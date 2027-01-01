// The code that writes a tailored CV and cover letter loads without the desktop app, so our servers can run the same code (docs/superpowers/specs/2026-12-30-server-prepares-design.md).
// Guard: release — without it one new import quietly drags most of the app into the server's image, or Electron, and preparing on our servers breaks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {NAMES} from '../../../lib/ai/chosen.js';
import {ENGINES} from '../../../lib/ai/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ENTRIES = ['lib/cv.js', 'lib/cv-inplace-run.js', 'lib/cv-docx-tailor.js', 'lib/job-letter.js', 'lib/cv-windows.js', 'lib/prepare-cv.js', 'lib/prepare-letter.js'];
// Every file those may load, apart from the words (i18n/). Adding one is fine when it stands alone too: no Electron, no store, no window of the app.
const ALLOWED = new Set([
  'cv/template.js', 'lib/ai/anthropic-api.js', 'lib/ai/chosen.js', 'lib/ai/contract.js', 'lib/ai/free-key.js',
  'lib/ai/models.js', 'lib/ai/names.js', 'lib/ai/refusals.js', 'lib/ai/schema.js', 'lib/cv-docx-tailor.js',
  'lib/cv-docx.js', 'lib/cv-inplace-review.js', 'lib/cv-inplace-run.js', 'lib/cv-inplace.js', 'lib/cv-look.js',
  'lib/cv-windows.js', 'lib/cv.js', 'lib/docx/edit.js', 'lib/docx/fonts.js', 'lib/docx/xml.js',
  'lib/docx/zip.js', 'lib/form-address.js', 'lib/job-letter.js', 'lib/log-days.js', 'lib/log.js',
  'lib/office.js', 'lib/open-outside.js', 'lib/pdf-edit/compact.js', 'lib/pdf-edit/fonts.js', 'lib/pdf-edit/layout.js',
  'lib/pdf-edit/lex.js', 'lib/pdf-edit/photos.js', 'lib/pdf-edit/stack.js', 'lib/pdf-edit/write.js', 'lib/prepare-cv.js', 'lib/prepare-letter.js', 'lib/private-file.js', 'lib/tailor-feedback.js', 'lib/session-tab.js',
  'renderer/os.js', 'renderer/same-job.js', 'shared/app-core/writing-rules.js',
]);

/** Every file the entries import statically, and every package they name. */
function loaded() {
  const files = new Set(ENTRIES), packages = new Set();
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    for (const found of source.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'/gm)) {
      const name = found[1] || found[2];
      if (name.startsWith('.')) files.add(path.relative(root, path.resolve(root, path.dirname(file), name)).split(path.sep).join('/'));
      else if (!name.startsWith('node:')) packages.add(name);
    }
  }
  return {files: [...files].filter(file => !file.startsWith('i18n/')).sort(), packages: [...packages].sort()};
}

test('the CV and letter code loads only its own files', () => {
  assert.deepEqual(loaded().files.filter(file => !ALLOWED.has(file)), []);
});

test('the CV and letter code needs no Electron', () => {
  assert.equal(loaded().packages.includes('electron'), false);
});

test('the engine names are the engine table\'s', () => {
  assert.deepEqual(NAMES, Object.keys(ENGINES));
});
