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

test('a list that offers only the kind of place: typed once the second reading agreed it means the recorded source', () => {
  const kinds = ['LinkedIn', 'Company website', 'Job board', 'Other'], picked = { ...answer('Job board'), first_heard: true };
  assert.equal(floorJobSource({ ...picked, agreed: true }, kinds, 'Example Board').value, 'Job board');
  assert.equal(floorJobSource(picked, kinds, 'Example Board').value, '', 'not agreed: left to the person');
  assert.equal(floorJobSource({ ...picked, agreed: true }, [...kinds, 'Example Board'], 'Example Board').value, '', 'an option names the source itself: that one, or the person');
});

test('A242: with no recorded source a saved line answers, once the second reading agreed; it is never a personal trait', () => {
  const options = fields[0].options, saved = { ...answer('Other', 'other_saved'), category: 'demographic', first_heard: true };
  assert.deepEqual([floorJobSource({ ...saved, agreed: true }, options, '').value, floorJobSource({ ...saved, agreed: true }, options, '').category], ['Other', 'normal']);
  assert.equal(floorJobSource(saved, options, '').value, '', 'not agreed: left to the person');
  assert.equal(floorJobSource(saved, options, '').category, 'normal');
  assert.equal(floorJobSource({ ...saved, agreed: true }, options, 'Example Board').value, '', 'the recorded source is offered: it wins over the saved line');
  const words = { ...saved, value: 'the company careers page', agreed: true };
  assert.equal(floorJobSource(words, [], 'Example Board').value, '', 'a free-text box with a recorded source: the saved line never replaces it');
  assert.equal(floorJobSource(words, [], '').value, 'the company careers page');
});

test('A242: the whole ask types the saved line\'s option for a how-did-you-hear question', async () => {
  const { answerForm } = await import('../src/extension.js');
  const said = { ...answer('Other', 'other_saved'), category: 'demographic', first_heard: true, declares: 'none', source: 'How did you hear about us: the company careers page or another place' };
  const env = { PROFILE_TEXT: 'Name: Ada', ANSWERS_TEXT: said.source, KNOWLEDGE_TEXT: '', jobSource: async () => '' };
  const out = await answerForm(env, { url: 'https://example.test/job/3', fields }, agreeing(async () => reply([said])));
  assert.equal(out.answers.find((a) => a.field === 'heard').value, 'Other');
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

test('"added by hand" is our own note, never a source the form or the AI gets', async () => {
  const { answerContext } = await import('../src/extension.js');
  const env = (found) => ({ PROFILE_TEXT: '', ANSWERS_TEXT: '', jobSource: async () => found, store: { findJob: async () => null, kit: async () => null } });
  assert.deepEqual([(await answerContext(env('added by hand'), 'https://example.test/job/4')).via, (await answerContext(env('Example Board'), 'https://example.test/job/4')).via], ['', 'Example Board']);
});
