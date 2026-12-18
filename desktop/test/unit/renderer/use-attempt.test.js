// What "Use" on a proposed answer shows while the employer's form checks the value (renderer/use-attempt.js settleAttempt, drawn by pages/need-proposal.js).
// Why (owner's 0.9.71 retest, 18 Dec 2026, A02): on 9fin, Use on the last numeric field left the editor disabled on "Checking…" after the form had the value and the app had
// recorded 0 left (the fill's answer took 18.2 s); only closing and reopening the drawer cleared it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CHECK_LIMIT_MS, settleAttempt} from '../../../renderer/use-attempt.js';

const LABEL = 'Expected salary (GBP)';
const atPress = {pending: [LABEL]};
const waiting = {state: 'waiting', value: '85000', at: 1000, report: atPress};

test('9fin: a fresh report with the field no longer empty settles "Checking…" as filled, in place, before the fill\'s own answer', () => {
  const zeroLeft = {pending: [], optional: []};
  assert.equal(settleAttempt(waiting, zeroLeft, LABEL, 1000 + 2000).state, 'filled');
  assert.equal(settleAttempt(waiting, atPress, LABEL, 1000 + 2000).state, 'waiting', 'the report from the press itself proves nothing');
  assert.equal(settleAttempt(waiting, {pending: [LABEL]}, LABEL, 1000 + 2000).state, 'waiting', 'a fresh report that still lists it: keep checking');
});

test('a check that takes too long becomes a recoverable error, never a disabled editor for good', () => {
  const late = settleAttempt(waiting, atPress, LABEL, 1000 + CHECK_LIMIT_MS);
  assert.equal(late.state, 'failed');
  assert.equal(late.timedOut, true);
  assert.equal(late.value, '85000', 'the typed value stays in the box for Use again');
  assert.equal(settleAttempt(waiting, atPress, LABEL, 1000 + CHECK_LIMIT_MS - 1).state, 'waiting');
});

test('a filled row that a fresh report lists as empty again reads as failed (as before); nothing else changes', () => {
  const filled = {state: 'filled', value: '85000', report: atPress};
  assert.equal(settleAttempt(filled, {pending: [LABEL]}, LABEL, 5000).state, 'failed');
  assert.equal(settleAttempt(filled, {pending: []}, LABEL, 5000).state, 'filled');
  assert.equal(settleAttempt(filled, atPress, LABEL, 5000).state, 'filled', 'the same report as at the press');
  assert.equal(settleAttempt(undefined, atPress, LABEL, 5000), undefined);
});
