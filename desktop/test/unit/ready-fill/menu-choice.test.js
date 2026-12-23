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

// A244 (23 Dec 2026): without this word the night took a list's own "Other" for the answer itself, and the form counted as done without its details.
test('a list\'s own "Other" is told apart from a choice that means the answer', async () => {
  const said = more => ({messages: {create: async () => ({stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({choice: 'Other', searches: [], ...more})}]})}});
  const body = {label: 'How did you hear about us?', value: 'A meetup', options: ['Podcast', 'Other'], searchable: true, tried: ['meetup']};
  assert.deepEqual(await menuChoiceAnswer(said({catch_all: true}))(body), {ok: true, choice: 'Other', catchAll: true, searches: []});
  assert.deepEqual(await menuChoiceAnswer(said({catch_all: false}))(body), {ok: true, choice: 'Other', searches: []});
});

test('a failed pick on our server is logged with its reason, without the form\'s text', async () => {
  const logged = [];
  const answer = menuChoiceAnswer({messages: {create: async () => { throw new Error('the engine refused the schema'); }}}, {}, (...line) => logged.push(line));
  assert.deepEqual(await answer(ask), {ok: true, choice: '', unanswered: true});
  assert.match(logged[0][1], /menu choice not picked: the engine refused the schema/);
  assert.ok(!JSON.stringify(logged).includes('Allow all'));
});
