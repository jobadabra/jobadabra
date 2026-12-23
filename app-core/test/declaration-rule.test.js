// A factual declaration about the applicant (a public official, a criminal record, a need for accommodation) is a knockout question, not a legal one (owner, 20 Oct 2026):
// filled from a saved answer, otherwise only proposed so the app asks once and remembers; a certification follows the consent rule (owner, 23 Dec 2026). Guards the ask's wording and the floors it rests on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DECLARATION_RULE } from '../src/answer-declarations.js';
import { ANSWER_EXAMPLES } from '../src/answer-examples.js';
import { answerForm } from '../src/extension.js';

let seen;
const ask = async (fields, answers) => {
  const client = { messages: { create: async (request) => { seen = request; return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], answers }) }] }; } } };
  const env = { PROFILE_TEXT: '# Alex', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: '', CV_FACTS_TEXT: '', store: { findJob: async () => null, kit: async () => null } };
  return (await answerForm(env, { url: 'https://example.com/j', fields, page_text: 'x' }, client)).answers;
};
const answer = (over) => ({ field: 'a', value: 'No', confidence: 'high', note: '', category: 'knockout', use: 'fill', fact: 'none', ...over });
const question = { field: 'a', label: 'Have you been a public official in the last 5 years?', type: 'combobox', required: true, options: ['Yes', 'No'] };

test('the ask says a declaration of fact is a knockout question, never legal, and shows an example', async () => {
  await ask([question], []);
  const system = JSON.stringify(seen.system);
  assert.ok(system.includes(JSON.stringify(DECLARATION_RULE).slice(1, 80)));
  assert.match(DECLARATION_RULE, /never "legal"/);
  assert.ok(ANSWER_EXAMPLES.includes('public official'));
});

// Why (20 Dec 2026): this test used to expect a typed "No" resting on the work permit, which says nothing about being a public official. Typed from a saved line: declared-facts.test.js.
test('a declaration with no saved line behind it is left, whatever fact the AI names; a legal one stays an empty kind', async () => {
  for (const fact of ['none', 'work_permit']) assert.deepEqual((await ask([question], [answer({ fact, declares: 'person', source: '' })])).map((a) => [a.value, a.use]), [['', 'kind']], fact);
  const legal = await ask([{ ...question, type: 'checkbox' }], [answer({ category: 'legal', fact: 'work_permit' })]);
  assert.deepEqual(legal.map((a) => [a.value, a.category, a.use]), [['', 'legal', 'kind']]);
});
