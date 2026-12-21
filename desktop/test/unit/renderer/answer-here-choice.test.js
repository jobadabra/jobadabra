// Answer on a question the answers queue cannot hold asks first: answer it here, or "Open and fill in Chrome" (renderer/pages/answer-here-dialog.js, used by pages/jobs-readiness-queue.js).
// Why (owner's 0.9.71 retest, 18 Dec 2026, A05): on 9fin, Answer started a Chrome application and its autofill, and a toast explained it only afterwards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {choiceOf} from '../../../renderer/answer-here-choice.js';

test('the pop-up\'s close: a typed answer, no Chrome choice, nothing on Close or an empty Save', () => {
  assert.deepEqual(choiceOf('save', '  85000 '), {answer: '85000'});
  assert.equal(choiceOf('save', '   '), null);
  assert.equal(choiceOf('chrome', 'typed but not saved'), null);
  assert.equal(choiceOf('', '85000'), null, 'Close or Esc never opens Chrome and never saves');
});

test('readiness Answer cannot invoke a browser fallback or offer a Chrome fill', () => {
  const source = fs.readFileSync(new URL('../../../renderer/pages/jobs-readiness-queue.js', import.meta.url), 'utf8');
  const dialog = fs.readFileSync(new URL('../../../renderer/pages/answer-here-dialog.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /fallback\(|openExternal\(|sessionFillAgain\(/);
  assert.doesNotMatch(dialog, /openFillChrome|how = 'chrome'/);
  assert.match(source, /rememberAnswer\(left, choice\.answer\)/);
});
