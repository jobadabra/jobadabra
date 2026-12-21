// Answer on a question the answers queue cannot hold asks first: answer it here, or "Open and fill in Chrome" (renderer/pages/answer-here-dialog.js, used by pages/jobs-readiness-queue.js).
// Why (owner's 0.9.71 retest, 18 Dec 2026, A05): on 9fin, Answer started a Chrome application and its autofill, and a toast explained it only afterwards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {choiceOf} from '../../../renderer/answer-here-choice.js';

test('the pop-up\'s close: a typed answer, Chrome only when pressed, nothing on Close or an empty Save', () => {
  assert.deepEqual(choiceOf('save', '  85000 '), {answer: '85000'});
  assert.equal(choiceOf('save', '   '), null);
  assert.deepEqual(choiceOf('chrome', 'typed but not saved'), {chrome: true});
  assert.equal(choiceOf('', '85000'), null, 'Close or Esc never opens Chrome and never saves');
});

test('9fin: Answer never starts the Chrome fill before the person chose it in the pop-up', () => {
  const source = fs.readFileSync(new URL('../../../renderer/pages/jobs-readiness-queue.js', import.meta.url), 'utf8');
  const fn = name => source.slice(source.indexOf(`async function ${name}`), source.indexOf('\n}\n', source.indexOf(`async function ${name}`)));
  const elsewhere = fn('elsewhere'), body = fn('answerOrOpen');
  assert.match(elsewhere, /if \(fallback\) \{ await answerOrOpen\(job, left, fallback, formOnly, stay\); return; \}/, 'elsewhere hands the fallback only to answerOrOpen');
  assert.doesNotMatch(elsewhere.replace('answerOrOpen(job, left, fallback, formOnly, stay)', ''), /fallback\(\)/, 'and never runs it itself');
  const formOnly = body.indexOf('formOnly.includes(left)'), asked = body.indexOf('askAnswerHere('), started = body.indexOf('fallback()', asked);
  assert.ok(formOnly > 0 && formOnly < asked, 'a one-job or consent question goes to its form before any pop-up, never saved for every job (Codex review on #4926)');
  assert.ok(asked > 0 && started > asked && body.indexOf('await fallback()', formOnly) < asked, 'any other question opens Chrome only after askAnswerHere');
  assert.match(source, /elsewhere\(job, queue, labels, asked, fallback, queued\?\.unavailable \|\| \[\], stay\)/, 'the queue passes its form-only questions');
  assert.match(body, /choice\?\.chrome\) \{ await fallback\(\)/, 'and only on the Chrome choice');
  assert.match(body, /rememberAnswer\(left, choice\.answer\)/, 'an answer typed here is kept with the answers');
});
