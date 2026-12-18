// One number per thing on a session page (owner, 9 Dec 2026: "the numbers don't add up": 7 of 9, "8 filled and 2 left", "2 actions remaining"): the bar, the status
// line, the list's title and the Filled answers fold all count from renderer/session-summary.js, and they agree on the demo's Acme Robotics form.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {formCounts, listWords} from '../../../renderer/session-summary.js';

const acme = JSON.parse(fs.readFileSync(new URL('../../../demo/review.json', import.meta.url), 'utf8')).find(state => state.id === 'd2');

test('the demo form: 7 of 9 filled, 2 left, and the filled list holds exactly the 7 (an answered optional field is not one of them)', () => {
  const counts = formCounts(acme);
  assert.deepEqual([counts.done, counts.total, counts.left], [7, 9, 2]);
  assert.equal(counts.filled.length, counts.done, 'Filled answers (N) is the bar\'s N');
  assert.equal(counts.filled.length + counts.left, counts.total, 'filled + left = required');
  assert.ok(!counts.filled.some(field => acme.optional.includes(field.label)));
});

test('the status line, the list title and the bar say the same numbers', () => {
  const counts = formCounts(acme);
  const words = listWords({open: acme.pending.length, kind: 'answer', counts});
  assert.equal(words.status, 'Your turn: 2 answers, then submit in Chrome');
  assert.equal(words.title, 'Answer these 2');
  assert.equal(words.bar.text, '7/9');
  assert.equal(words.bar.title, '7 of 9 form items complete');
  assert.equal(words.bar.width, '78%');
  const said = [words.status, words.title].map(text => Number(/\d+/.exec(text)[0]));
  assert.deepEqual(said, [counts.left, counts.left], 'the open rows are the fields left');
});

test('review and done read from the same function', () => {
  assert.equal(listWords({open: 1, kind: 'check'}).status, 'Ready for review: check 1 answer, then submit in Chrome');
  assert.equal(listWords({open: 6, kind: 'check'}).title, 'Check these 6');
  assert.equal(listWords({open: 0}).status, 'Ready: submit in Chrome');
  assert.equal(listWords({open: 0}).bar, null, 'no form reported: no bar');
});

test('an account page has no application counts', () => {
  assert.equal(formCounts({...acme, account: true}).hasForm, false);
  assert.equal(formCounts(null).total, 0);
});

test('manual consent and judge-only blockers keep the checklist in review even after the last answer', () => {
  const withAnswer = listWords({open: 2, manual: 1, needs: 'I agree'});
  assert.match(withAnswer.title, /Answer this 1/);
  assert.match(withAnswer.title, /1 in the form/);
  const consentOnly = listWords({open: 1, manual: 1, needs: 'I agree'});
  assert.doesNotMatch(consentOnly.status, /submit/i);
  assert.match(consentOnly.title, /1 in the form/);
  const outsideCount = listWords({open: 0, needs: 'I agree'});
  assert.equal(outsideCount.status, 'Needs you: I agree');
  assert.doesNotMatch(outsideCount.title, /Nothing left/i);
});
