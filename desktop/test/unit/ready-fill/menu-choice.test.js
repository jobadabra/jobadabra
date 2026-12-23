// The night's menu picks: what it kept is forgotten when the page shows it was wrong, and nothing is asked when there is nothing to choose.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {menuChoiceAnswer} from '../../../ready-fill/menu-choice.mjs';

const client = asked => ({messages: {create: async () => { asked.push(1); return {stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({choice: 'Allow all', agreement: false})}]}; }}});
const ask = {label: 'A cookie banner', value: 'Accept cookies', options: ['Allow all', 'Manage preferences']};

test('a choice the page contradicted is forgotten, not asked and kept again', async () => {
  const asked = [], answer = menuChoiceAnswer(client(asked));
  assert.equal((await answer(ask)).choice, 'Allow all');
  assert.equal((await answer(ask)).choice, 'Allow all');
  assert.equal(asked.length, 1, 'kept for the same banner');
  assert.deepEqual(await answer({...ask, forget: true}), {ok: true, forgotten: true});
  assert.equal(asked.length, 1, 'forgetting asks nothing');
  await answer(ask);
  assert.equal(asked.length, 2, 'asked anew after forgetting');
});

test('nothing to choose from, or nothing wanted: no AI call', async () => {
  const asked = [], answer = menuChoiceAnswer(client(asked));
  assert.equal((await answer({...ask, options: []})).choice, '');
  assert.equal((await answer({...ask, value: ''})).choice, '');
  assert.equal(asked.length, 0);
});
