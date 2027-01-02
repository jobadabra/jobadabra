// A form ask the AI never answered is counted (app-core/src/answer-route.js → env.onAnswerTimeout), so how long a form may wait is chosen from numbers.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { answerRoute } from '../src/answer-route.js';

const ask = async (failure) => {
  const counted = [];
  await answerRoute({ onAnswerTimeout: (said) => counted.push(said) }, { url: 'https://forms.example.test/a', fields: [{ field: 'note', label: 'Note', type: 'text' }] }, {
    answerForm: async () => { throw failure; }, answerContext: async () => ({}), json: (said) => said, clientFor: () => ({ engine: 'antigravity' }), price: {}, model: 'm',
  });
  return counted;
};

test('a timeout is counted under its engine; any other failure is not', async () => {
  assert.deepEqual(await ask(Object.assign(new Error('Antigravity did not answer within 300 s'), { kind: 'timeout' })), [{ engine: 'antigravity' }]);
  assert.deepEqual(await ask(Object.assign(new Error('no valid answer'), { kind: 'failed' })), []);
});
