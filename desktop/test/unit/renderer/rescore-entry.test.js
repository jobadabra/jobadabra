// The Jobs bar's old-scores row (owner, 5 Nov 2026: "let's move this into this card") and the one severity table (suggestions.js LOOK tones) Focus sorts by.
// The bar's own order, groups and dots: test/unit/renderer/jobs-notices.test.js. Plain functions, no DOM.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RESCORE_KEY, rescoreEntries} from '../../../renderer/rescore-entry.js';
import {LOOK, SEVERITY, bySeverity, entryParts, severityOf} from '../../../renderer/suggestions.js';
import {noticeTitle, callHint} from '../../../renderer/rescore-words.js';

test('old scores are one row: the notice\'s own sentence, its hint, "N scored with old settings" and a Re-score button (it opens Score first); none at 0 or while a re-score runs', () => {
  const [entry, ...more] = rescoreEntries({count: 10});
  assert.equal(more.length, 0);
  assert.equal(entry.key, RESCORE_KEY);
  assert.equal(entry.title, noticeTitle(10), 'the sentence Strategy says');
  assert.equal(entry.detail, callHint);
  assert.equal(entry.short, '10 scored with old settings', 'the bar\'s words (owner, 9 Dec 2026)');
  assert.deepEqual(entry.actions, [{label: 'Re-score', do: 'rescore', count: 10}], 'the press opens the Score first dialog, which says what it re-scores');
  assert.deepEqual(entry.answers, [], 'no Not now: an old score is not a suggestion to dismiss');
  assert.equal(entry.blocking, false, 'a named row of the folded line, like the drawers\' rows');
  assert.deepEqual(rescoreEntries({count: 0}), []);
  assert.deepEqual(rescoreEntries({count: 5, running: true}), [], 'while it runs its own card says so');
  assert.deepEqual(rescoreEntries(), []);
});

test('severity: one table, from each kind\'s tone; red is bad, yellow is warn, everything else (good too) reads as info', () => {
  assert.deepEqual(SEVERITY.map(item => item.key), ['bad', 'warn', 'info']);
  const kinds = {letter: 'bad', 'questions-error': 'bad', rescore: 'warn', details: 'warn', insight: 'warn', rejection: 'warn', visits: 'warn', learned: 'info', 'desktop-ai': 'info', week: 'info', hosted: 'info', skills: 'info'};
  for (const [kind, severity] of Object.entries(kinds)) assert.equal(severityOf({kind}), severity, kind);
  assert.equal(severityOf({kind: 'a-kind-nobody-wrote'}), 'info', 'an unknown kind is info, never a guess of red');
});

test('class loop: every kind the bar can draw has a severity from LOOK alone, and its row follows the same tone', () => {
  for (const kind of Object.keys(LOOK)) assert.ok(['bad', 'warn', 'info'].includes(severityOf({kind})), kind);
  for (const [kind, look] of Object.entries(LOOK)) assert.equal(entryParts({kind, actions: []}).tone, look.tone, `${kind}: the row's edge follows its tone`);
});

test('Focus sorts by severity: red, then yellow in the order given, then blue', () => {
  assert.deepEqual(bySeverity([{kind: 'learned', n: 1}, {kind: 'letter', n: 2}, {kind: 'details', n: 3}, {kind: 'rescore', n: 4}]).map(item => item.n), [2, 3, 4, 1]);
});
