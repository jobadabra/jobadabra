// Guard: privacy — a code a site e-mailed never reaches the form record, the log, a report or "What was sent": every reader of the page leaves its boxes out by the one shape rule, in both copies of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {codeGroups} from '../../../ready-fill/code-boxes.mjs';

const read = path => fs.readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');
const body = text => text.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ');

test('the page script and the app know a code by the same rule', () => {
  const source = body(codeGroups.toString());
  assert.ok(body(read('extension/page/code-boxes.js')).includes(source), 'extension/page/code-boxes.js and desktop/ready-fill/code-boxes.mjs differ');
});

test('every reader of a form\'s answers leaves the code out', () => {
  for (const file of ['extension/page/fill-read.js', 'desktop/ready-fill/form-answers.mjs', 'desktop/ready-fill/live.mjs', 'desktop/ready-fill/page-fields.mjs']) assert.match(read(file), /codeGroups|__jobadabraCodeGroups/i, file);
  assert.match(read('desktop/ready-fill/live-fields.mjs'), /code = codes\.includes\(u\).*'page'/, 'the phone\'s list names the question, never its letters');
  const files = read('extension/page-files.js');
  assert.ok(files.indexOf('page/code-boxes.js') < files.indexOf('page/fill-read.js'), 'loaded before the reader that asks it');
});

test('no log line or answer of the code step carries the code, and a report\'s picture blanks it', () => {
  for (const file of ['desktop/lib/code-step.js', 'desktop/ready-fill/code-step.mjs', 'desktop/renderer/pages/code-step.js']) {
    const source = read(file);
    assert.doesNotMatch(source, /\blog\([^\n]*\b(?:code|text|letters|value)\b\s*[,})]/, file);
    assert.doesNotMatch(source, /uiLog|localStorage|sessionDraft|writePrivate|console\./, file);
  }
  for (const file of ['desktop/renderer/pages/report.js', 'desktop/renderer/pages/app-feedback.js']) assert.match(read(file), /withoutCode\(\(\) => window\.pilot\.feedbackPrepare/, file);
  assert.match(read('desktop/renderer/ready-review.css'), /\.hides-code \.code-step input \{ color: transparent; \}\n\.hides-code \.live-view \{ visibility: hidden; \}/);
});
