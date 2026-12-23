// A229: a value kept from an earlier fill that is one of our own marks is never put back on a page, and the field is named, not the value.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {markedKept, theirsOf} from '../../../lib/kept-theirs.js';

test('A229: a kept mark is left out of what a refill puts back, whoever wrote it', () => {
  const each = (field, label, value, mine = false) => ({field, label, answer: {value, mine, declares: 'none', use: 'fill'}});
  const kept = {answers: [each('q1', 'Expected day rate', '❓'), each('q2', 'Notice', 'One month (guess)', true), each('q3', 'Company', 'Acme', true)], cleared: []};
  assert.deepEqual(theirsOf(kept).map(value => value.field), ['q3']);
  assert.deepEqual(markedKept(kept), ['Expected day rate', 'Notice']);
});
