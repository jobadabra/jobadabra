// A weak knockout answer (the AI said nothing saved settles it, sure of its guess or not) is asked once more to read the saved facts again; a second answer replaces it only when
// the saved words it quotes are really saved.
// Why (owner's 0.9.72 fill, 19 Dec 2026): the Free engine answered "What is your notice period?" with fact "none", confidence medium, while the profile held the notice,
// so it was only proposed (a knockout guess). Made-up profile and form; the model is a fake that plays both answers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agreeing } from './helpers/knockout-agrees.js';
import { answerForm } from '../src/extension.js';
import { quotesSaved, weakAnswer } from '../src/answer-missing.js';

const PROFILE = 'Name: Alex Doe\nNotice period / earliest start: 1 month, counted from the end of the month';
const notice = { field: 'notice', label: 'What is your notice period?', type: 'text', required: true };
const city = { field: 'city', label: 'City', type: 'text' };
const reply = (answers) => ({ stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', answers }) }] });
const guess = { field: 'notice', value: '2 weeks', confidence: 'medium', note: 'typical notice', category: 'knockout', use: 'propose', fact: 'none', link_box: 'none', declares: 'none' };
const town = { field: 'city', value: 'Basel', confidence: 'high', note: '', category: 'contact', use: 'fill', fact: 'home_location', link_box: 'none' };
const model = (second) => { const asked = []; return { asked, client: agreeing(async (request) => { asked.push(request.messages[0].content); return reply(asked.length === 1 ? [guess, town] : second); }) }; };
const fill = (client, traces = []) => answerForm({ PROFILE_TEXT: `${PROFILE}\nCity: Basel`, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', onAnswer: (t) => traces.push(t) }, { url: 'https://forms.example.com/a', fields: [notice, city], page_text: '' }, client);

test('a notice the profile states, first answered "none" and unsure, is asked once more and typed from the saved fact', async () => {
  const { asked, client } = model([{ ...guess, value: '1 month', confidence: 'high', use: 'fill', fact: 'notice_period', note: 'Notice period / earliest start: 1 month' }]);
  const traces = [];
  const { answers } = await fill(client, traces);
  assert.equal(asked.length, 2, 'one more ask');
  assert.ok(asked[1].includes('"notice"') && !asked[1].includes('"city"') && /said nothing saved settles these/.test(asked[1]), 'only the weak field, with the note');
  assert.deepEqual(answers.map((a) => [a.field, a.value, a.use, a.fact]), [['notice', '1 month', 'fill', 'notice_period'], ['city', 'Basel', 'fill', 'home_location']]);
  assert.deepEqual([traces[0].reread, traces[0].settled], [1, 1]);
});

test('still "none", or a fact it cannot quote from the saved text: the first answer stays a proposal; nothing weak: no second ask', async () => {
  const { client } = model([guess]);
  const [first] = (await fill(client)).answers;
  assert.deepEqual([first.value, first.use], ['2 weeks', 'propose']);
  // a guess re-labelled with a fact key, quoting words that are not saved, is not typed (Claude review, #4963)
  for (const note of ['stated in the profile', 'Notice period: 2 weeks', 'Name: Alex Doe']) {
    const relabelled = model([{ ...guess, confidence: 'high', use: 'fill', fact: 'notice_period', note }]);
    const traces = [];
    const [held] = (await fill(relabelled.client, traces)).answers;
    assert.deepEqual([held.value, held.use, traces[0].settled], ['2 weeks', 'propose', 0], note);
  }
  const sure = model([]);
  sure.client = agreeing(async (request) => { sure.asked.push(request); return reply([{ ...guess, value: '1 month', confidence: 'high', use: 'fill', fact: 'notice_period' }, town]); });
  await fill(sure.client);
  assert.equal(sure.asked.length, 1);
});

test('only a weak knockout is asked again (any other guess is typed already); a restored value is the form\'s own; a quote counts only when saved', () => {
  assert.equal(weakAnswer(guess, notice), true);
  assert.equal(weakAnswer({ ...guess, confidence: 'high' }, notice), true, 'a sure guess rests on no saved fact either (23 Dec 2026)');
  for (const category of ['normal', 'contact', 'preference', 'legal', 'demographic', 'consent', 'written']) assert.equal(weakAnswer({ ...guess, category }, notice), false, category);
  assert.equal(weakAnswer(guess, { ...notice, kept_value: '1 month' }), false);
  assert.equal(weakAnswer({ ...guess, value: '' }, notice), false);   // nothing guessed, nothing to settle
  assert.equal(quotesSaved({ note: '"notice period / EARLIEST start:  1 month"' }, PROFILE), true);   // case, spaces and quote marks aside
  assert.equal(quotesSaved({ note: '1 month' }, PROFILE), false);   // too short to show where it came from
});
