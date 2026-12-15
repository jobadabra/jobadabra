// Guard: release — the packaged app must hold every file its own code imports: a static relative import from main.js, start.js or lib/** that points outside the build's
// files (package.json build.files) works from source and in every test, then fails to load in the installed app.
// Why (15 Dec 2026, review on #4787): lib/linkedin-messages-read.js imported ../ready-fill/settle.mjs, which the build did not ship; unit and integration tests run from
// source, so nothing caught it. This reads each shipped file's static imports and checks them against build.files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FILES = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8')).build.files.filter(pattern => !pattern.startsWith('!'));
/** Whether build.files ships this desktop-relative path ('dir/**' patterns and exact files; the list holds no other kind). */
const shipped = relative => FILES.some(pattern => (pattern.endsWith('/**') ? relative.startsWith(pattern.slice(0, -2)) : relative === pattern));
const walk = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
const STATIC = /^\s*(?:import|export)\s[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/gm;   // `import … from './x'` and `export … from './x'`, never a dynamic import()

test('every static relative import of the shipped app code points at a file the build ships', () => {
  const sources = ['main.js', 'start.js', ...walk(path.join(DESKTOP, 'lib')).map(file => path.relative(DESKTOP, file))].filter(file => /\.(m?js|cjs)$/.test(file) && fs.existsSync(path.join(DESKTOP, file)));
  assert.ok(sources.length > 100, `only ${sources.length} files read: this test would test little`);
  const missing = [];
  for (const file of sources) {
    const text = fs.readFileSync(path.join(DESKTOP, file), 'utf8');
    for (const [, spec] of text.matchAll(STATIC)) {
      const target = path.relative(DESKTOP, path.resolve(DESKTOP, path.dirname(file), spec)).split(path.sep).join('/');
      if (!target.startsWith('..') && !shipped(target)) missing.push(`${file} → ${target}`);
    }
  }
  assert.deepEqual(missing, [], 'imported by shipped code but not in package.json build.files');
});
