import test from 'node:test';
import assert from 'node:assert/strict';
import {reportable, whyKey} from '../../../renderer/connect-report-model.js';

test('the button shows only after a try that did not connect', () => {
  const tried = {reason: 'cancelled', at: 0};
  assert.equal(reportable(undefined, false), null, 'nothing before a try');
  assert.equal(reportable(tried, true), null, 'gone once connected');
  assert.equal(reportable(tried, false), tried);
  const stall = {reason: 'no-answer', stalled: true, at: 0};
  assert.equal(reportable(stall, false, {now: 30_000}), null);
  assert.equal(reportable(stall, false, {now: 61_000}), stall);
  assert.equal(reportable(undefined, true, {lost: true, now: 5}).reason, 'signed-out', 'connected but not working is reportable too');
});

test('a reason code becomes plain words, an unknown one says only that it stopped', () => {
  assert.deepEqual(['cancelled', 'timeout', 'password', 'no-answer', 'xyz'].map(whyKey), ['whyClosed', 'whyTimeout', 'whyRefused', 'whyNoAnswer', 'whyOther']);
});
