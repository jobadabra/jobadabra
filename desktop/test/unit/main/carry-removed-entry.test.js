// "Really delete when asked": an entry removed on one computer must not come back because the other computer added one since.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {joined} from '../../../lib/store/joined.js';

const words = (...topics) => JSON.stringify({words: topics.map(topic => ({topic, words: 'made up'}))});

test('a word removed on the other computer stays removed', () => {
  // Both once held "salary" and "notice". The account (theirs) had "salary" removed; this computer (mine) added "visa".
  const made = joined('learned-words.json', words('salary', 'notice', 'visa'), words('notice'));
  assert.deepEqual(JSON.parse(made.text).words.map(each => each.topic).sort(), ['notice', 'visa']);
});
