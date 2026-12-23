// A231: a statement the person must accept reaches the app whole; only a text past the one shared cap is cut, at a word, with "…". Every place uses the same length.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { FULL_MAX, fullWordings, shownQuestion } from '../../desktop/renderer/full-question.js';

const read = file => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const window = {};
new Function('window', read('extension/page/required-mark.js'))(window);
const cut = window.__jobadabraCut;
const STATEMENT = `${'I certify that the facts in this application are true and complete to the best of my knowledge. '.repeat(8)}False statements are grounds for rejection of this application or for immediate discharge.`;

test('A231: a statement over 500 characters is kept and shown whole', () => {
  assert.ok(STATEMENT.length > 800);
  assert.equal(cut(STATEMENT), STATEMENT);
  const full = fullWordings({ asks: [{ label: cut(STATEMENT) }] });
  assert.equal(shownQuestion(full, STATEMENT.slice(0, 120)), STATEMENT);
});

test('A231: past the cap a text ends at a word with "…", never mid-word', () => {
  const long = cut('wording '.repeat(2000));
  assert.ok(long.length <= FULL_MAX);
  assert.match(long, /wording…$/);
});

test('A231: every place that cuts a label uses the same length', () => {
  for (const file of ['extension/page/required-mark.js', 'desktop/renderer/full-question.js']) assert.match(read(file), new RegExp(`\\b${FULL_MAX}\\b`), file);
  for (const file of ['extension/page/review-payload.js', 'extension/page/open-asks.js', 'extension/page/fill-marks.js', 'extension/page/fill-report.js', 'extension/fill-flow.js', 'app-core/src/answer-route.js', 'desktop/ready-fill/form-answers.mjs'])
    assert.deepEqual(read(file).split('\n').filter(line => /label[^\n]{0,60}slice\(0, ?500\)|label\(unit\)\)\.slice\(0, ?500\)|question\(unit\)\)\.slice\(0, ?500\)/.test(line)), [], file);
});
