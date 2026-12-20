// "Have you ever been employed by <this company> before?" answered from the CV (owner, 18 Dec 2026, via coordinator 27: "Answer 'No' when the CV's full employment history
// doesn't list the company; ask when it's listed or the history is unclear"). The owner's case: Nebius's required knockout was held as a guess, so Full automation sent nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerForm } from '../src/extension.js';
import { FACT_RULE } from '../src/answer-facts.js';

const ask = async (answers) => {
  const client = { messages: { create: async () => ({ stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers }) }] }) } };
  const env = { PROFILE_TEXT: '# Alex', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: '', CV_FACTS_TEXT: 'Employers: Acme (2019-2024), Beta (2024-)', store: { findJob: async () => null, kit: async () => null } };
  return (await answerForm(env, { url: 'https://example.com/j', fields: [{ field: 'q', label: 'Have you ever been employed by Nebius before?', type: 'select', required: true, options: ['Yes', 'No'] }], page_text: 'x' }, client)).answers;
};
const answer = (over) => ({ field: 'q', value: 'No', confidence: 'high', note: '', category: 'knockout', use: 'fill', fact: 'employment_history', link_box: 'none', declares: 'worked_here', ...over });

test('the owner\'s case: "No" resting on the CV\'s employment history is typed, though the question is a knockout', async () => {
  assert.deepEqual((await ask([answer()])).map((a) => [a.value, a.use]), [['No', 'fill']]);
});

test('positive control: the same knockout as a guess (nothing saved settles it) stays a proposal for the person', async () => {
  assert.equal((await ask([answer({ fact: 'none', confidence: 'medium', declares: 'none' })]))[0].use, 'propose');
  assert.equal((await ask([answer({ use: 'propose' })]))[0].use, 'propose', 'the AI proposing it (the employer is listed, or the history is unclear) is kept');
});

test('the prompt says the rule and its two exceptions', () => {
  assert.match(FACT_RULE, /worked for this employer before, when the CV or Profile lists their employment history and this employer is not in it: "No", fact "employment_history"/);
  assert.match(FACT_RULE, /when this employer is in it, or the history looks incomplete, it is a proposal/);
});
