// A weak form answer (the AI said nothing saved settles it, and was not sure) is asked once more to read the saved facts again; a second answer on a saved fact replaces it.
// Why (owner's 0.9.72 fill, 19 Dec 2026): the Free engine answered "What is your notice period?" with fact "none", confidence medium, while the profile held the notice,
// so it was only proposed (a knockout guess). Made-up profile and form; the model is a fake that plays both answers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerForm } from '../src/extension.js';
import { weakAnswer } from '../src/answer-missing.js';

const PROFILE = 'Name: Alex Doe\nNotice period / earliest start: 1 month, counted from the end of the month';
const notice = { field: 'notice', label: 'What is your notice period?', type: 'text', required: true };
const city = { field: 'city', label: 'City', type: 'text' };
const reply = (answers) => ({ stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', answers }) }] });
const guess = { field: 'notice', value: '2 weeks', confidence: 'medium', note: 'typical notice', category: 'knockout', use: 'propose', fact: 'none', link_box: 'none' };
const town = { field: 'city', value: 'Basel', confidence: 'high', note: '', category: 'contact', use: 'fill', fact: 'home_location', link_box: 'none' };
const model = (second) => { const asked = []; return { asked, client: { messages: { create: async (request) => { asked.push(request.messages[0].content); return reply(asked.length === 1 ? [guess, town] : second); } } } }; };
const fill = (client, traces = []) => answerForm({ PROFILE_TEXT: `${PROFILE}\nCity: Basel`, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', onAnswer: (t) => traces.push(t) }, { url: 'https://forms.example.com/a', fields: [notice, city], page_text: '' }, client);

test('a notice the profile states, first answered "none" and unsure, is asked once more and typed from the saved fact', async () => {
  const { asked, client } = model([{ ...guess, value: '1 month', confidence: 'high', use: 'fill', fact: 'notice_period', note: 'stated in the profile' }]);
  const traces = [];
  const { answers } = await fill(client, traces);
  assert.equal(asked.length, 2, 'one more ask');
  assert.ok(asked[1].includes('"notice"') && !asked[1].includes('"city"') && /said nothing saved settles these/.test(asked[1]), 'only the weak field, with the note');
  assert.deepEqual(answers.map((a) => [a.field, a.value, a.use, a.fact]), [['notice', '1 month', 'fill', 'notice_period'], ['city', 'Basel', 'fill', 'home_location']]);
  assert.deepEqual([traces[0].reread, traces[0].settled], [1, 1]);
});

test('still "none" on the second ask: the first answer stays a proposal; nothing weak: no second ask', async () => {
  const { client } = model([guess]);
  const [first] = (await fill(client)).answers;
  assert.deepEqual([first.value, first.use], ['2 weeks', 'propose']);
  const sure = model([]);
  sure.client.messages.create = async (request) => { sure.asked.push(request); return reply([{ ...guess, value: '1 month', confidence: 'high', use: 'fill', fact: 'notice_period' }, town]); };
  await fill(sure.client);
  assert.equal(sure.asked.length, 1);
});

test('only a weak answer is asked again: legal, demographic, consent and written keep their own rules, a restored value is the form\'s own', () => {
  assert.equal(weakAnswer(guess, notice), true);
  assert.equal(weakAnswer({ ...guess, confidence: 'high' }, notice), false);
  for (const category of ['legal', 'demographic', 'consent', 'written']) assert.equal(weakAnswer({ ...guess, category }, notice), false, category);
  assert.equal(weakAnswer(guess, { ...notice, kept_value: '1 month' }), false);
});
