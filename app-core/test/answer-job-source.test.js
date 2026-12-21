// A146 (owner, 22 Dec 2026: "We should track it down… how did we get/reach that job"): "How did you first hear about this job?" is answered from the job's own recorded
// source (the match's found_via), never asked of the person and never guessed: an option is picked only when it names that source, otherwise the field stays open.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agreeing } from './helpers/knockout-agrees.js';
import { FACT_KEYS, FACT_RULE, floorJobSource } from '../src/answer-facts.js';

const reply = (answers) => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5, billing: 'subscription' },
  content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', answers }) }] });
const fields = [{ field: 'heard', label: 'How did you first hear about this job?', type: 'select', options: ['Example Board', 'LinkedIn', 'A friend', 'Other'], required: true }];
const answer = (value, fact = 'job_source') => ({ field: 'heard', value, use: 'fill', fact, category: 'normal', confidence: 'high' });

test('the floor keeps an option that names the recorded source and clears every other', () => {
  const options = fields[0].options;
  assert.equal(floorJobSource(answer('Example Board'), options, 'Example Board').value, 'Example Board');
  assert.equal(floorJobSource(answer('example board'), [], 'Example Board').use, 'fill', 'a free-text box takes the source in the same words');
  for (const [value, via] of [['LinkedIn', 'Example Board'], ['Example Board', ''], ['A friend', 'Example Board']]) {
    const out = floorJobSource(answer(value), options, via);
    assert.deepEqual([out.value, out.use], ['', 'propose'], `${value} / ${via || 'no source'}: left open for the person`);
  }
  assert.equal(floorJobSource(answer('Yes', 'referral_source'), options, 'Example Board').value, 'Yes', 'a question that is not about how they first heard (first_heard unset) is not this floor');
  for (const fact of ['none', 'referral_source', 'other_saved']) {   // decided by the question, not the tag (Claude review on #5156)
    const out = floorJobSource({ ...answer('LinkedIn', fact), first_heard: true }, options, 'Example Board');
    assert.deepEqual([out.value, out.use], ['', 'propose'], `an untagged (${fact}) answer to the question is cleared`);
  }
});

test('the ask is given the job\'s recorded source and told to answer a how-did-you-hear question only from it', async () => {
  assert.ok(FACT_KEYS.includes('job_source'));
  assert.match(FACT_RULE, /Found via/);
  const seen = [];
  const { answerForm } = await import('../src/extension.js');
  const client = agreeing(async (request) => { seen.push(request); return reply([answer('Example Board')]); });
  const env = { PROFILE_TEXT: 'Name: Ada', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', jobSource: async () => 'Example Board' };
  const out = await answerForm(env, { url: 'https://example.test/job/1', fields }, client);
  assert.match(seen[0].messages[0].content, /Found via: Example Board/);
  assert.equal(out.answers.find((a) => a.field === 'heard').value, 'Example Board');
  const none = await answerForm({ ...env, jobSource: async () => '' }, { url: 'https://example.test/job/2', fields }, agreeing(async () => reply([answer('LinkedIn')])));
  assert.ok(!none.answers.some((a) => a.field === 'heard' && a.value), 'no recorded source: nothing typed, the field is left for the person');
});
