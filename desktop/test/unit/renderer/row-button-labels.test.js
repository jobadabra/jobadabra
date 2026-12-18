// Jobs row actions fit their labels, with room for all seven translations and the busy spinner.
// The widest measured label, "Откликнуться автоматически", needs 194 px. Keep the 27-character limit
// and the 22-character limit for busy labels with a spinner (owner, 16 Dec 2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.join(here, '../../..');
const read = file => fs.readFileSync(path.join(desktop, file), 'utf8');
// The labels .row-main buttons are given (pages/jobs-render.js, pages/jobs-apply-row.js, apply-settings-model.js ROW_APPLY_WORDS).
const LABELS = {'pages/jobs': ['viewSession', 'reviewSubmit', 'opened', 'checkingShort', 'retryApply', 'preparing'], 'pages/common': ['continue', 'preparing', 'dismiss'],
  'pages/jobs-help': ['applyInChrome', 'applyInBackground', 'applyAutomatically']};

test('every row button label fits its available width in every language', () => {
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

test('Jobs actions fit their labels beside the right-aligned menu, including stacked rows', () => {
  const css = read('renderer/style.css');
  assert.match(css, /\.row-actions \{[^}]*flex-wrap: nowrap;[^}]*justify-content: flex-end;/);
  assert.match(css, /\.row-actions \.row-main \{ width: 17em;[^}]*max-width: max-content;/);
  assert.doesNotMatch(css, /\.row-actions \.row-main \{[^}]*min-width: [1-9]/);
});
