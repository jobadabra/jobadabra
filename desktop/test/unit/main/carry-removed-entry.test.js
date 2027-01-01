// "Really delete when asked": an entry removed on one computer must not come back because the other computer added one since.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {joined, remembered} from '../../../lib/store/joined.js';

const words = (...topics) => JSON.stringify({words: topics.map(topic => ({topic, words: 'made up'}))});

test('a word removed on the other computer stays removed', () => {
  // Both once held "salary" and "notice". The account (theirs) had "salary" removed; this computer (mine) added "visa".
  const made = joined('learned-words.json', words('salary', 'notice', 'visa'), words('notice'), remembered('learned-words.json', words('salary', 'notice')));
  assert.deepEqual(JSON.parse(made.text).words.map(each => each.topic).sort(), ['notice', 'visa']);
});

test('a placed answer stays gone when the other computer only counted another try', () => {
  const kept = (...each) => JSON.stringify({answers: each}), one = tries => ({label: 'Notice period', value: 'made up', url: '', tries});
  const made = joined('waiting-answers.json', kept(), kept(one(1)), remembered('waiting-answers.json', kept(one(0))));
  assert.deepEqual(JSON.parse(made.text).answers, []);
});

test('a miss removed on one computer stays gone when the other saw it again', () => {
  const miss = count => ({fingerprint: 'abc123', count, lastSeen: count});
  const made = joined('misses.json', '[]', JSON.stringify([miss(2)]), remembered('misses.json', JSON.stringify([miss(1)])));
  assert.deepEqual(JSON.parse(made.text), []);
});
