// The log line of a learning post names every part's count and the sum the site counts against the install's daily line (lib/recipes.js sentCounts): no content, only whole numbers.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sentCounts} from '../../../lib/recipes.js';

const many = n => Array.from({length: n}, (_, i) => ({i, text: 'never in the log'}));

test('every part is counted with the site\'s own caps, and `counted` is their sum', () => {
  const counts = sentCounts({samples: many(4), outcomes: many(10), cards: many(2), submits: many(1), questions: many(55), flows: many(3), aliasUse: many(2), applications: many(1), proposals: many(0),
    unfilled: many(6), ladder: many(70), proposalUses: many(9), intel: {terms: many(2), dismissals: many(30), snapshot: many(60)}});
  assert.deepEqual(counts, {samples: 4, outcomes: 10, cards: 2, submits: 1, questions: 40, flows: 3, aliasUse: 2, applications: 1, proposals: 0, unfilled: 6, ladder: 40, intel: 83, proposalUses: 9, counted: 192});
  assert.ok(Object.values(counts).every(Number.isInteger), 'whole numbers only');
});

test('the owner\'s day: 4 samples and 10 outcomes in the old log line can still be most of the line', () => {
  const quiet = sentCounts({samples: many(4), outcomes: many(10)});
  assert.equal(quiet.counted, 14);
  assert.equal(sentCounts({intel: {snapshot: many(60)}, ladder: many(40)}).counted, 101, 'a post with no sample at all');
  assert.equal(sentCounts().counted, 0);
});
