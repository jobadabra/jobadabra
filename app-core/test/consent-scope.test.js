// "Tick consent boxes for me" covers every consent about the application, required or optional, never marketing and never a statement about the applicant
// (owner, 17 Dec 2026, asked via AskUserQuestion: "All but marketing"; the Lyceum form's optional "I consent to the recording of interviews…" box stopped a Full
// automation send, and Nebius's two required consent selects were left as "legal/consent: always your choice"). Guards app-core/src/answer-declarations.js CONSENT_RULE,
// its examples, and that the real field shapes become the gated consent kind the extension ticks (checkbox and select).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONSENT_RULE } from '../src/answer-declarations.js';
import { ANSWER_EXAMPLES } from '../src/answer-examples.js';
import { answerForm } from '../src/extension.js';

let seen;
const ask = async (fields, answers) => {
  const client = { messages: { create: async (request) => { seen = request; return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], answers }) }] }; } } };
  const env = { PROFILE_TEXT: '# Alex', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: '', CV_FACTS_TEXT: '', store: { findJob: async () => null, kit: async () => null } };
  return (await answerForm(env, { url: 'https://example.com/j', fields, page_text: 'x' }, client)).answers;
};
const consent = (over) => ({ field: 'a', value: 'checked', confidence: 'high', note: '', category: 'consent', use: 'fill', fact: 'none', ...over });
// The real shapes (17 Dec 2026): Lyceum on Ashby (an optional checkbox), Nebius on Greenhouse (two required selects).
const LYCEUM = { field: 'a', label: 'I consent to the recording of interviews for documentation and evaluation purposes.', type: 'checkbox', required: false };
const NEBIUS_POLICY = { field: 'a', label: 'I have read Nebius’s Candidates Privacy Policy.', type: 'select', required: true, options: ['Yes'] };
const NEBIUS_RETAIN = { field: 'a', label: 'Do you consent to Nebius retaining your data for consideration for future roles?', type: 'select', required: true, options: ['Yes', 'No'] };

test('the rule covers optional consents and reading a policy, and leaves marketing and statements about the applicant out', async () => {
  await ask([LYCEUM], []);
  assert.ok(JSON.stringify(seen.system).includes(JSON.stringify(CONSENT_RULE).slice(1, 80)), 'the rule is in the ask');
  assert.match(CONSENT_RULE, /required or optional/);
  assert.match(CONSENT_RULE, /record/);
  assert.match(CONSENT_RULE, /future roles|talent pool/);
  assert.match(CONSENT_RULE, /have read the privacy policy/);
  assert.match(CONSENT_RULE, /newsletter|marketing/);
  assert.doesNotMatch(CONSENT_RULE, /Refusal, optional marketing/, 'optional is no longer a reason to leave a consent');
  assert.ok(ANSWER_EXAMPLES.includes('recording of interviews'));
  assert.ok(ANSWER_EXAMPLES.includes('newsletter'));
});

test('the real shapes read as consent become the gated kind the extension ticks or picks', async () => {
  const box = await ask([LYCEUM], [consent()]);
  assert.deepEqual(box.map((a) => [a.category, a.use, a.consent, a.value]), [['legal', 'kind', true, 'checked']], 'Lyceum: the optional box');
  for (const field of [NEBIUS_POLICY, NEBIUS_RETAIN]) {
    const got = await ask([field], [consent({ value: 'Yes' })]);
    assert.deepEqual(got.map((a) => [a.category, a.use, a.consent, a.value]), [['legal', 'kind', true, 'Yes']], field.label);
  }
});

// Nebius, 17 Dec 2026: "Location" and "immigration assistance" were held as proposals and the log could not say why; the answer trace now names each held one's kind.
test('the answer trace names each held proposal: its category, fact, confidence and the AI\'s own use, never its value', async () => {
  let trace;
  const client = { messages: { create: async () => ({ stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], answers: [
    { field: 'loc', value: 'Remote', confidence: 'low', note: '', category: 'knockout', use: 'propose', fact: 'home_location' }] }) }] }) } };
  const env = { PROFILE_TEXT: '# Alex', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: '', CV_FACTS_TEXT: '', store: { findJob: async () => null, kit: async () => null }, onAnswer: (t) => { trace = t; } };
  await answerForm(env, { url: 'https://example.com/j', fields: [{ field: 'loc', label: 'Location', type: 'select', required: true, options: ['Remote', 'Amsterdam'] }], page_text: 'x' }, client);
  assert.deepEqual(trace.proposedKinds, ['loc:knockout:home_location:low:ai-propose']);
  assert.ok(!JSON.stringify(trace.proposedKinds).includes('Remote'), 'no value in the log');
});

// 22 Dec 2026, seen live on 0.9.93 with "Accept consents" on: a required "Data Consent" drawn as a radio pair came back legal with no consent reading, so nothing pressed it
// (owner: "it should be ticked automatically"). A consent asked as radios or Yes/No buttons is a consent like any other; the form's own agreeing option is the value.
const RADIO = { field: 'a', label: 'Data Consent', type: 'radio', required: true, options: ['I agree', 'No, I do not agree'] };

test('a consent asked as a radio pair becomes the gated kind, with the agreeing option as its value', async () => {
  assert.match(CONSENT_RULE, /radio/);
  assert.doesNotMatch(CONSENT_RULE, /radio group remains/);
  const got = await ask([RADIO], [consent({ value: 'I agree' })]);
  assert.deepEqual(got.map((a) => [a.category, a.use, a.consent, a.value]), [['legal', 'kind', true, 'I agree']]);
  for (const over of [{ value: 'Maybe' }, { value: '', use: 'propose' }, { value: 'I agree', confidence: 'low' }]) {
    assert.deepEqual((await ask([RADIO], [consent(over)])).map((a) => [a.consent, a.value]), [[false, '']], JSON.stringify(over));
  }
});
