// The questions a closed form still asked: each named one once, so the row's "answer 1 question" has its box in the drawer (renderer/pages/closed-questions.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {closedQuestions} from '../../../renderer/live-card.js';

// Coordinator 27, 18 Dec 2026 (owner's screenshot): the row counted one question, the closed card showed none.
test('a closed form keeps the questions it still asked, each named one once', () => {
  assert.deepEqual(closedQuestions({pending: ['* Earliest start date *', 'earliest start date', '2 more fields', '']}), ['Earliest start date']);
  assert.deepEqual(closedQuestions({missing: ['Salary expectation']}), ['Salary expectation'], 'an older extension sends only the missing ones');
  assert.deepEqual(closedQuestions(null), []);
  assert.deepEqual(closedQuestions({pending: ['3 more fields']}), [], 'nothing named: nothing to ask');
});

test('the drawer offers answer controls only for reusable questions', () => {
  const state = {pending: ['Confirm you are not a robot', 'Upload notice', 'CV file', 'Employment declaration', 'Notice period'],
    personalChoices: ['* Employment declaration *', 'Upload notice']};
  assert.deepEqual(closedQuestions(state), ['Notice period']);
  assert.deepEqual(closedQuestions({missing: ['CAPTCHA', 'SMS code']}), []);
});
