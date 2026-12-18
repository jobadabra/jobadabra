// What an Apply batch says about a job the store holds (lib/background-apply-words.js HELD, read by background-apply-controller.js by the hold's reason).
// Why (owner's 0.9.71 retest, 18 Dec 2026, A12): Flink's Submit had no confirmation, and the words pointed to the browser instead of verifying the outcome.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {HELD} from '../../../lib/background-apply-words.js';

test('a Submit without a confirmation is held as the outcome to verify, not a page to open', () => {
  assert.match(HELD.submission_outcome_unknown, /verify the outcome/i);
  assert.doesNotMatch(HELD.submission_outcome_unknown, /browser/i);
  assert.match(HELD.opened_in_browser, /browser/, 'a job really opened in the browser keeps its words');
});
