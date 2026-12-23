// Guard: safety — a question is filled with our own guess only when nothing is at stake; a fact, an agreement or an unread one stays a suggestion the person confirms.
// Why (owner, 23 Dec 2026): preferences with no fact at stake, "Yes, fill them in (Recommended)"; not facts, permits, legal, private, pay, or anything an employer can reject on.
// Made-up form; a fake model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typeGuess } from '../src/answer-facts.js';
import { answerForm } from '../src/extension.js';

const guess = (over) => ({ field: 'q', value: 'Email', use: 'propose', fact: 'none', confidence: 'low', category: 'preference', at_stake: 'nothing', declares: 'none', ...over });

test('a preference with nothing at stake is typed as our own guess, however unsure', () => {
  for (const over of [{}, { category: 'normal' }, { fact: 'contact' }, { confidence: 'medium' }]) assert.deepEqual([typeGuess(guess(over)).use, typeGuess(guess(over)).guess], ['fill', true], JSON.stringify(over));
});

test('a fact, an agreement, an answer without the reading, or a kind with its own rule stays a suggestion', () => {
  for (const over of [{ at_stake: 'fact' }, { at_stake: 'agreement' }, { at_stake: undefined }, { category: 'knockout' }, { category: 'contact' }, { category: 'legal' }, { category: 'demographic' }, { category: 'written' },
    { category: 'office_commitment' }, { fact: 'salary' }, { fact: 'home_location' }, { fact: 'work_permit' }, { fact: 'links' }, { declares: 'person' }, { value: 'https://example.test/me' }]) {
    const out = typeGuess(guess(over));
    assert.deepEqual([out.use, out.guess], ['propose', undefined], JSON.stringify(over));
  }
});

test('on a form: the contact channel is filled and marked, the text-message sign-up is only shown, a box is never ticked on a guess', async () => {
  const fields = [{ field: 'channel', label: 'How should we contact you?', type: 'select', options: ['Email', 'Phone'] }, { field: 'sms', label: 'Text me about new jobs?', type: 'radio', options: ['Yes', 'No'] }, { field: 'box', label: 'I prefer mornings', type: 'checkbox' }];
  const client = { messages: { create: async (request) => {
    // The one other question asked of these answers is whether they say who the person is (demographic-check.js): they do not.
    const body = request.output_config.format.schema.properties.answers ? { eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
      answers: [guess({ field: 'channel' }), guess({ field: 'sms', value: 'No', at_stake: 'agreement' }), guess({ field: 'box', value: 'checked', category: 'normal' })] }
      : { verdicts: fields.map((_, id) => ({ id, personal: false, line: '', says: 'neither' })) };
    return { stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify(body) }] };
  } } };
  const { answers } = await answerForm({ PROFILE_TEXT: '- Email: alex@example.test', ANSWERS_TEXT: '', store: { findJob: async () => null, kit: async () => null } }, { url: 'https://forms.example.test/a', fields, page_text: '' }, client);
  assert.deepEqual(answers.map((a) => [a.field, a.use, a.guess === true]), [['channel', 'fill', true], ['sms', 'propose', false], ['box', 'propose', false]]);
});
