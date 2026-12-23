// A question an earlier fill left empty although a saved line answers it is asked again with that line beside it (src/saved-pointers.js); nothing unsaved can come in that way.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerForm } from '../src/extension.js';
import { pointersBlock } from '../src/saved-pointers.js';

const LINE = 'Platform Engineer at Acme, a SaaS company', ASK = 'Have you worked in a SaaS company?';
const fields = [{ field: 'q1', label: ASK, type: 'text' }, { field: 'q2', label: 'City', type: 'text' }];

test('only a line saved now, for a question of this form, is named', async () => {
  const env = { savedLinesFor: () => [{ question: ASK, lines: [LINE, 'Never saved'] }, { question: 'Another form\'s question', lines: [LINE] }] };
  const block = await pointersBlock(env, fields, { profile: `- ${LINE}` });
  assert.ok(block.includes(LINE) && !block.includes('Never saved') && !block.includes('Another form'), block);
  assert.equal(await pointersBlock(env, fields, { profile: 'City: Basel' }), '');
  assert.equal(await pointersBlock({ savedLinesFor: () => { throw new Error('x'); } }, fields, { profile: LINE }), '');
});

test('the form\'s own call carries it, in the message and not among the saved texts', async () => {
  const calls = [], client = { messages: { create: async (body) => { calls.push(body); return { content: [{ type: 'text', text: JSON.stringify({ eligible: true, answers: fields.map((f) => ({ field: f.field, value: 'Yes', confidence: 'high', category: 'normal', fact: 'none', use: 'fill', source: '' })) }) }], usage: {} }; } } };
  await answerForm({ PROFILE_TEXT: LINE, ANSWERS_TEXT: '', store: { findJob: async () => null, kit: async () => null }, savedLinesFor: () => [{ question: ASK, lines: [LINE] }] }, { url: 'https://example.com/j', fields }, client);
  assert.match(JSON.stringify(calls[0].messages), /saved_lines_for_these_questions/);
  assert.doesNotMatch(JSON.stringify(calls[0].system), /saved_lines_for_these_questions/);
});
