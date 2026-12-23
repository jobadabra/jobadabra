// Guard: release — the form server's image (jobadabra-web ops/hosted/ready-fill/Dockerfile) copies the app's files one by one; without this, a new import here breaks that image, and only the private repo's tests see it.
// Why (23 Dec 2026): #5334 made lib/apply-eligibility.js import the app's log and store code; it was merged green here, and the image's test turned red there.
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url)), NIGHT = 'desktop/ready-fill';
const WHOLE = [`${NIGHT}/`, 'extension/', 'app-core/src/'];   // folders the image copies whole
// The app's files the image copies by name. A new one needs its COPY line in the Dockerfile first (that pull request lands before this one); better: keep the file the server uses free of the import.
const NAMED = new Set([
  ...[
    'account-judge', 'ai/models', 'ai/stop-of', 'apply-eligibility', 'confirmation-judge', 'form-address', 'form-judge', 'kept-decisions',
    'ladder/rung1-kept', 'ladder/rung2-sketch', 'ladder/rung3-digest', 'ladder/value-class', 'option-pick', 'page-kind', 'popup-pick', 'session-tab',
    'submit-proof', 'triage-read', 'triage-reader',
  ].map(name => `desktop/lib/${name}.js`),
  ...['apply-triage-mode', 'full-question', 'open-to-apply', 'row-check', 'same-job'].map(name => `desktop/renderer/${name}.js`),
  'desktop/shared/alias-schema.js',
]);

/** Every file the server's own files reach by relative imports -> the file that asks for it first. */
function reached() {
  const from = new Map(), queue = readdirSync(path.join(ROOT, NIGHT)).filter(name => /\.m?js$/.test(name)).map(name => `${NIGHT}/${name}`);
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (file.startsWith('desktop/shared/')) continue;   // generated from extension/ and app-core/ (the staging step)
    for (const [, spec] of readFileSync(path.join(ROOT, file), 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|import\s+)'(\.\.?\/[^']+)'/g)) {
      const next = path.posix.join(path.posix.dirname(file), spec);
      const real = existsSync(path.join(ROOT, next)) || next.startsWith('desktop/shared/');   // else it is the text of a file the night writes (extension-copy.mjs)
      if (real && !from.has(next)) { from.set(next, file); queue.push(next); }
    }
  }
  return from;
}

test('the files the form server uses import only what its image carries', () => {
  const outside = [...reached()].filter(([file]) => !WHOLE.some(folder => file.startsWith(folder)));
  assert.ok(outside.some(([file]) => file === 'desktop/lib/submit-proof.js'), 'the walk reached the Submit gate\'s own check');
  assert.deepEqual(outside.filter(([file]) => !NAMED.has(file)).map(([file, by]) => `${by} imports ${file}: not in the form server's image`), []);
  assert.deepEqual([...NAMED].filter(file => !outside.some(([each]) => each === file)), [], 'named, but no longer used');
});
