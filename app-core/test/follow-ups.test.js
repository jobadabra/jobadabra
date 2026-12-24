// A follow-up question is answered for the answer the question above it really got, else it is left to the person (A300, 24 Dec 2026).
// Guard: data — a contradicting pair ("needs sponsorship: Yes" with "N/A" under it) tells an employer something false about the right to work.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settleFollows } from '../src/follow-ups.js';
import { answerForm } from '../src/extension.js';

const fields = [{ field: 'spons', label: 'Will you require sponsorship?', type: 'select', options: ['Yes', 'No'] }, { field: 'basis', label: 'If "yes" to the previous question, what is the basis of your work authorization?', type: 'text', hint: 'If "no", list "N/A".' }];
const a = (field, value, more = {}) => ({ field, value, use: 'fill', category: 'knockout', fact: 'none', declares: 'none', confidence: 'high', note: '', ...more });
const on = (assumed) => [{ field: 'basis', on: 'spons', assumed }];
const basis = (answers, follows, more = {}) => { const { answers: out, said } = settleFollows(answers, follows, { fields, ...more }); const { value, use, declares } = out.find((each) => each.field === 'basis'); return [value, use, declares, said]; };

test('it fits the answer above: both ways stay as they are', () => {
  assert.deepEqual(basis([a('spons', 'No'), a('basis', 'N/A')], on('no')), ['N/A', 'fill', 'none', []]);
  assert.deepEqual(basis([a('spons', 'Yes'), a('basis', 'Student visa, until 2028')], on('Yes')), ['Student visa, until 2028', 'fill', 'none', []]);
});

test('it was written for another answer: left to the person, also when it was only suggested', () => {
  for (const use of ['fill', 'propose']) assert.deepEqual(basis([a('spons', 'Yes'), a('basis', 'N/A', { use })], on('No')), ['', 'propose', 'held', ['basis:other_answer']]);
  assert.deepEqual(basis([a('basis', 'N/A')], on('No'), { filled: [{ field: 'spons', value: 'Yes' }] })[3], ['basis:other_answer'], 'the question above is already answered on the form');
});

test('the one above is open or only suggested: only suggested too; a chain goes along; one nobody named is untouched', () => {
  assert.deepEqual(basis([a('basis', 'N/A')], on('No')), ['N/A', 'propose', 'none', ['basis:open']]);
  assert.equal(basis([a('spons', 'No', { use: 'propose' }), a('basis', 'N/A')], on('No'))[1], 'propose');
  const chain = settleFollows([a('spons', 'Yes'), a('basis', 'N/A'), a('until', '-')], [{ field: 'until', on: 'basis', assumed: 'N/A' }, ...on('No')], { fields });
  assert.deepEqual(chain.answers.map((each) => each.use), ['fill', 'propose', 'propose']);
  const same = [a('spons', 'Yes'), a('basis', 'N/A')];
  for (const none of [undefined, [], [{ field: 'basis', on: 'basis', assumed: 'x' }]]) assert.deepEqual(settleFollows(same, none, { fields }).answers, same);
});

test('the whole ask: the person\'s table answers sponsorship after the AI, and the follow-up written for the other answer is not shown; the hint goes with the question', async () => {
  let sent = '';
  const client = { messages: { create: async (args) => {
    if (!args.output_config.format.schema.properties.follow_ups) return { content: [{ type: 'text', text: '{"verdicts":[]}' }] };
    sent = JSON.stringify(args.messages);
    return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], private_fields: [], follow_ups: on('No'),
      permit_asks: [{ field: 'spons', asks: 'sponsorship', countries: ['DE'], named: true, searched: false, waits_on: '', yes: 'Yes', no: 'No' }],
      answers: [a('spons', 'No', { fact: 'sponsorship' }), a('basis', 'N/A', { use: 'propose' })] }) }] };
  } } };
  const table = { nationality: ['IN'], rows: [{ codes: ['DE'], status: 'no, needs sponsorship' }] };
  const out = await answerForm({ PROFILE_TEXT: 'Nationality: Indian', ANSWERS_TEXT: '', WORK_TABLE: table, store: { findJob: async () => null, kit: async () => null } }, { url: 'https://jobs.example.test/1', fields, page_text: 'Berlin' }, client);
  const of = (field) => out.answers.find((each) => each.field === field);
  assert.equal(of('spons').value, 'Yes');
  assert.equal(of('basis').value, '');
  assert.ok(sent.includes('list \\\\\\"N/A'), 'the hint reaches the AI');
});
