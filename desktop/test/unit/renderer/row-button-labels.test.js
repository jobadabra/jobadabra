// Every label a job row's main button can show fits its fixed width in all 7 languages (16 Dec 2026, owner: "fix ui (text overflow)": "Checking apply readines" was cut).
// Measured in the app (npm run shot, jobs page: each label's text width, a Range, against the button's room inside its padding): at 17em the room is ~197 px; the widest,
// "Откликнуться автоматически" (26 characters), needs 194, and the longest, "Postularse en segundo plano" (27), 180; so a label stays within 27 characters, and a busy one
// (ending "…", with the 16 px spinner beside it) within 22. A longer word for a row button needs a shorter one, or this width measured again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.join(here, '../../..');
const read = file => fs.readFileSync(path.join(desktop, file), 'utf8');
// The labels .row-main buttons are given (pages/jobs-render.js, pages/jobs-apply-row.js, apply-settings-model.js ROW_APPLY_WORDS).
const LABELS = {'pages/jobs': ['viewSession', 'reviewSubmit', 'opened', 'checkingShort', 'retryApply', 'preparing'], 'pages/common': ['continue', 'preparing'],
  'pages/jobs-help': ['applyInChrome', 'applyInBackground', 'applyAutomatically']};

test('every row button label fits its fixed width in every language', () => {
  assert.match(read('renderer/style.css'), /\.row-actions \.row-main \{ width: 17em;/, 'the width this was measured at');
  const long = [];
  for (const [file, keys] of Object.entries(LABELS)) {
    const source = read(`i18n/catalogs/${file}.js`);
    for (const key of keys) {
      const row = new RegExp(`\\n  ${key}: (\\[[^\\n]*?\\]),`).exec(source);
      assert.ok(row, `${file}.${key} is in its catalog`);
      for (const text of JSON.parse(row[1])) if ([...text].length > (text.endsWith('…') ? 22 : 27)) long.push(`${file}.${key}: ${text}`);
    }
  }
  assert.deepEqual(long, []);
});

test('a busy row button says a short word; the toast says the sentence', () => {
  const js = read('renderer/pages/jobs-apply-row.js');
  assert.match(js, /button\.textContent = t\('pagesJobs\.checkingShort'\)/);
  assert.match(js, /toastMessage\(t\('pagesJobs\.checkingReadiness'\)/);
});
