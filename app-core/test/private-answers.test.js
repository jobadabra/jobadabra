// Guard: privacy — without it the AI's copy of a passport, tax, bank or card number could be typed into a form, or sent with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { answerForm, handleExtension } from '../src/extension.js';
import { leaveKitPrivate } from '../src/private-answers.js';

const reply = (body) => ({ stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify(body) }] });
const said = (field, value) => ({ field, value, confidence: 'high', note: '', category: 'normal', use: 'fill', fact: 'other_saved', link_box: 'none', declares: 'none', source: '' });
const envOf = (PROFILE_TEXT) => ({ PROFILE_TEXT, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: { findJob: async () => null, kit: async () => null } });
const ask = async (rows, { profile = '# Alex Doe', named = [] } = {}) => {
  const client = { messages: { create: async (request) => (request.output_config.format.schema.properties.answers
    ? reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], permit_asks: [], private_fields: named, follow_ups: [], answers: rows.map((r) => said(r.field, r.value)) })
    : reply({ verdicts: [] })) } };
  return (await answerForm(envOf(profile), { url: 'https://forms.example.test/a', fields: rows.map(({ value, ...f }) => ({ type: 'text', required: true, ...f })), page_text: '' }, client)).answers;
};
const typed = (answers) => Object.fromEntries(answers.filter((a) => a.value !== '').map((a) => [a.field, a.value]));

test('an identity, tax, bank or card number is never typed or proposed, and a required one is left to the person', async () => {
  const rows = [['passport', 'Passport number', 'X1234567'], ['ahv', 'AHV number', '756.1234.5678.97'], ['ssn', 'Social security number', '123-45-6789'],
    ['tax', 'Tax number', '12/345/67890'], ['iban', 'IBAN', 'CH93 0076 2011 6238 5295 7'], ['card', 'Card number', '4111 1111 1111 1111']].map(([field, label, value]) => ({ field, label, value }));
  const answers = await ask(rows);
  assert.deepEqual(typed(answers), {});
  assert.deepEqual(answers.map((a) => [a.field, a.use, a.declares]), rows.map((r) => [r.field, 'kind', 'held']), 'each is marked for the person');
  assert.deepEqual(await ask(rows.map((r) => ({ ...r, required: false }))), [], 'an optional one stays empty, with no mark');
});

test('a field only the AI marks, in words the floor does not know, is left too', async () => {
  assert.deepEqual(typed(await ask([{ field: 'p', label: 'PESEL', value: '90010112345' }], { named: ['p'] })), {});
});

test('look-alikes are still filled', async () => {
  const rows = [{ field: 'zip', label: 'Postal code', value: '8001' }, { field: 'phone', label: 'Phone number', value: '+41 44 000 00 00' }, { field: 'job', label: 'ID of the job posting', value: 'REQ-1234' },
    { field: 'years', label: 'Years of experience', type: 'number', value: '9' }, { field: 'long', label: 'How have you handled secrets and API tokens?', type: 'textarea', value: 'With a vault.' }];
  assert.deepEqual(Object.keys(typed(await ask(rows))), ['zip', 'phone', 'job', 'years', 'long']);
});

test('a value the person saved for exactly that question is filled as before', async () => {
  const rows = [{ field: 'ahv', label: 'AHV number *', value: '756.1234.5678.97' }, { field: 'passport', label: 'Passport number', value: 'X1234567' }];
  assert.deepEqual(typed(await ask(rows, { profile: '# Alex Doe\n- AHV number: 756.1234.5678.97\n- Old passport: X1234567' })), { ahv: '756.1234.5678.97' });
});

test('the kit hands the page no drafted private value', async () => {
  const draft = (field, question, answer) => ({ field, question, answer });
  const kit = { answers: [draft('i', 'IBAN', 'CH93 0076'), draft('n', 'Notice period', '3 months'), draft('s', 'How do you handle secrets?', 'I keep them in a vault, rotate them, and never write one into a repository or a log.'), { question: 'IBAN', answer: 'mine' }] };
  assert.deepEqual(leaveKitPrivate(kit).answers.map((a) => a.field || a.answer), ['n', 's', 'mine']);
  const env = { EXTENSION_TOKEN: 't', store: { findJob: async () => ({ id: 'j1', url: 'https://forms.example.test/a' }), kit: async () => kit } };
  const got = await (await handleExtension(new Request('https://app.example.test/extension/kit?url=https%3A%2F%2Fforms.example.test%2Fa', { headers: { Authorization: 'Bearer t' } }), env)).json();
  assert.deepEqual(got.kit.answers.map((a) => a.field), ['n', 's']);
});
