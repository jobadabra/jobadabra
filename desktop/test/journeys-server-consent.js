// Journey: our server chooses a consent menu's lone "Yes" only with the consent setting on.
// Why (31 Dec 2026, a measured server run): a required "I have read the privacy policy" box with that one option stayed empty. Made-up form, fake model.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {menuChoiceAnswer} from '../ready-fill/menu-choice.mjs';

test('a privacy acknowledgement menu is agreed to on our server only when the consent setting is on', async () => {
  // The fake model agrees only when its instructions say an acknowledgement's one option is an agreement: it fails on the prompt before this.
  const client = {messages: {create: async request => ({stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({choice: 'Yes', agreement: /its one affirmative option[^.]*is that agreement/.test(request.system)})}]})}};
  const ask = {label: 'I have read the Candidates Privacy Policy.', value: 'Yes', options: ['Yes'], consent: true};
  assert.equal((await menuChoiceAnswer(client, {acceptConsents: true}, () => {})(ask)).choice, 'Yes');
  assert.equal((await menuChoiceAnswer(client, {}, () => {})(ask)).choice, '');
});
