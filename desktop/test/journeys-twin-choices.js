// J: the extension asks the app for a menu's choice when the list holds one text twice: the question is still asked, and a twin is never handed back to be pressed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pickChoice} from '../lib/server-pages.js';

test('J: a menu with one text twice: another choice is pressed, a twin is left to the person (23 Dec 2026, a refused schema)', async () => {
  const files = {}, storage = {settings: () => ({}), readText: name => files[name] ?? null, writeText: (name, text) => { files[name] = text; }};
  const saying = choice => ({messages: {create: async request => {
    const list = request.output_config.format.schema.properties.choice.enum;
    assert.equal(new Set(list).size, list.length, 'no repeated value in the schema');
    return {stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({choice})}]};
  }}});
  const body = value => ({label: 'How did you hear of us?', value, options: ['Friend', 'Job board', 'Friend']});
  assert.deepEqual(await pickChoice(storage, body('A jobs site'), {client: saying('Job board')}), {ok: true, choice: 'Job board'});
  assert.equal((await pickChoice(storage, body('A colleague'), {client: saying('Friend')})).choice, '');
});
