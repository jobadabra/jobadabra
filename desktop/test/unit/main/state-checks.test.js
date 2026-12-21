// States that cannot be, judged in the main process (lib/state-checks.js): a Send the page did not take, and a form that reached its answers with no copy kept. Each planted failure says its code; what a healthy run leaves says nothing.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CHECKS} from '../../../renderer/state-checks.js';
import {READ_WITHIN_MS, keptMissing, sendRefused} from '../../../lib/state-checks.js';

const UNKNOWN = 'submission_outcome_unknown', PRESS = 1_000_000_000;   // words-ok: our own hand-off reason id
const after = (afterPress, afterAt = PRESS + 5000, more = {}) => ({reason: UNKNOWN, afterPress, afterAt, submittedAt: PRESS, ...more});

test('A65: a form still open, a page that refused, or one that took the Send for spam, read within a minute of the press, is told with its word', () => {
  assert.deepEqual(['form', 'refused', 'spam'].map(word => sendRefused(after(word))), ['form-open', 'refused', 'spam']);
  assert.equal(sendRefused(after('refused', PRESS + READ_WITHIN_MS)), 'refused', 'the last second of the minute');
  assert.equal(sendRefused(after('form', PRESS + 5000, {submittedAt: 0, humanPressAt: PRESS})), 'form-open', 'the person\'s own press on the page');
});

test('a Send that went on, one never read after the press, one read long after it, or any other hand-over says nothing', () => {
  for (const quiet of [after('moved'), after(''), after('refused', 0), after('refused', PRESS - 1), after('refused', PRESS + READ_WITHIN_MS + 1), after('refused', PRESS + 5000, {submittedAt: 0}), {...after('refused'), reason: 'no_form'}, null, undefined]) assert.equal(sendRefused(quiet), '', JSON.stringify(quiet));   // words-ok: our own hand-off reason id
});

test('A58: a form that reached its answers and has no kept copy is told, unread or not written; a form with a copy, or none reached, is not', () => {
  assert.equal(keptMissing({reached: true, read: false, kept: false}), 'unread');
  assert.equal(keptMissing({reached: true, read: true, kept: false}), 'not-saved');
  for (const quiet of [{reached: true, read: false, kept: true}, {reached: true, read: true, kept: true}, {reached: false, read: false, kept: false}]) assert.equal(keptMissing(quiet), '', JSON.stringify(quiet));
});

test('every code these judges say is one the reporter lets out for that check', () => {
  assert.deepEqual(['form', 'refused', 'spam'].map(word => sendRefused(after(word))).filter(code => !CHECKS['send-refused'].includes(code)), []);
  assert.deepEqual(['unread', 'not-saved'].filter(code => !CHECKS['kept-missing'].includes(code)), []);
});
