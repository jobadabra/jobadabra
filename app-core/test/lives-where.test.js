// Guard: safety — where the person lives may be typed from their saved home ("Do you live in Switzerland?"); a permit, a visa, a citizenship or the right to work never follows from it.
// Why (20 Dec 2026, two held jobs of one form): "Do you currently reside in the location specified for this role?" was only proposed: the ask did not say the job's place, and the floor looked for the word "Yes" in the saved lines.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FACT_RULE } from '../src/answer-facts.js';
import { CHECK_INSTRUCTIONS, settleDeclared } from '../src/declared-facts.js';
import { answerForm, summary } from '../src/extension.js';

const HOME = 'Home: Lausanne, Switzerland', URL_ = 'https://jobs.example.test/1';
// The form's own ask may come twice (a sure guess is asked again, answer-missing.js); the check of a saved line is the one that wants verdicts.
const isCheck = (request) => !request.output_config.format.schema.properties.answers;
const fill = async (answer, { label = 'Do you live in Switzerland?', options = ['Yes', 'No'], type = 'radio', profile = `# Alex\n- ${HOME}`, location = '', states = 'yes' } = {}) => {
  const asked = [];
  const client = { messages: { create: async (request) => { asked.push(request); if (isCheck(request)) return { usage: {}, content: [{ type: 'text', text: states === 'busy' ? '' : JSON.stringify({ verdicts: JSON.parse(request.messages[0].content).map(({ id }) => ({ id, states })) }) }] }; return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
    answers: [{ field: 'a', value: 'Yes', confidence: 'high', note: '', category: 'knockout', use: 'fill', fact: 'home_location', declares: 'none', source: HOME, ...answer }] }) }] }; } } };
  const env = { PROFILE_TEXT: profile, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: '', CV_FACTS_TEXT: '', store: { findJob: async () => ({ id: 1, title: 'Engineer', company: 'Northwind', url: URL_, location }), kit: async () => null } };
  const { answers } = await answerForm(env, { url: URL_, fields: [{ field: 'a', label, type, required: true, options }], page_text: 'Apply' }, client);
  return { got: answers.map((a) => [a.value, a.use]), job: asked[0].messages[0].content, checked: asked.some(isCheck) ? JSON.parse(asked.find(isCheck).messages[0].content) : null };
};

test('"do you live there", yes or no, in any language: typed when the saved home line is quoted', async () => {
  assert.deepEqual((await fill({})).got, [['Yes', 'fill']]);
  assert.deepEqual((await fill({ value: 'Nein' }, { label: 'Wohnen Sie in Deutschland?', options: ['Ja', 'Nein'] })).got, [['Nein', 'fill']]);
});

test('no saved line behind it: only proposed (an account\'s home, a guess, a line the app wrote itself)', async () => {
  for (const [answer, over] of [[{ source: '' }, {}], [{ source: 'Home: Port Vale, Atlantis' }, {}], [{}, { profile: '# Alex' }], [{}, { profile: `# Alex\n- ${HOME} (guess)` }]])
    assert.deepEqual((await fill(answer, over)).got, [['Yes', 'propose']], JSON.stringify([answer, over]));
});

test('a place is still checked as a place: another country, a free text, an answer the form does not offer', async () => {
  assert.deepEqual((await fill({ value: 'France' }, { label: 'Country of residence', options: ['France', 'Switzerland'], type: 'select' })).got, [['France', 'propose']]);
  assert.deepEqual((await fill({ value: 'Port Vale' }, { label: 'Where do you live', options: [], type: 'text' })).got, [['Port Vale', 'propose']]);
  assert.deepEqual((await fill({ value: 'Maybe' })).got, [['Maybe', 'propose']]);
});

test('the first call\'s word is not enough: a second question must find that the saved line states the answer', async () => {
  for (const states of ['no', 'unsure', 'busy']) for (const label of ['Do you live in Switzerland?', 'Are you legally allowed to work in Switzerland?', 'Do you live in Switzerland and hold a work permit?'])
    assert.deepEqual((await fill({}, { label, states })).got, [['Yes', 'propose']], `${label} ${states}`);
  const { checked } = await fill({}, { label: 'Do you live where this role is?', location: 'Lausanne, Switzerland' });
  assert.deepEqual(checked, [{ id: 0, question: 'Do you live where this role is?', options: ['Yes', 'No'], answer: 'Yes', saved: HOME, job_place: 'Lausanne, Switzerland' }]);
  assert.deepEqual((await fill({ declares: 'stated', source: '' })).got, [['Yes', 'propose']], 'an AI that says "stated" itself');
  assert.equal((await fill({ use: 'propose', fact: 'none' })).checked, null, 'a guess with no saved fact has no line to check');
  assert.match(CHECK_INSTRUCTIONS, /for a question that asks one of these, alone or together with where they live, judge "no"/);
});

test('only one clear "yes" for this very answer types it: any other reply of the second question, or none, leaves it to the person', async () => {
  const says = (verdicts) => async () => ({ content: [{ type: 'text', text: JSON.stringify({ verdicts }) }] });
  const of = async (create) => (await settleDeclared([{ field: 'a', value: 'Yes', use: 'fill', category: 'knockout', fact: 'home_location', declares: 'none', source: HOME }],
    { fields: [{ field: 'a', label: 'Do you live in Switzerland?', type: 'radio', options: ['Yes', 'No'] }], lines: [HOME], client: { messages: { create } }, model: 'm' })).answers[0].use;
  assert.equal(await of(says([{ id: 0, states: 'yes' }])), 'fill');
  for (const [name, create] of Object.entries({
    'legal status': says([{ id: 0, states: 'no' }]), unsure: says([{ id: 0, states: 'unsure' }]), 'a word not offered': says([{ id: 0, states: 'both' }]), 'an empty list': says([]),
    'another id': says([{ id: 7, states: 'yes' }]), 'yes and no': says([{ id: 0, states: 'yes' }, { id: 0, states: 'no' }]),
    'a failed call': async () => { throw new Error('busy'); }, 'no content': async () => ({}), 'not JSON': async () => ({ content: [{ type: 'text', text: 'yes' }] }),
  })) assert.equal(await of(create), 'propose', name);
});

test('the right to work, a visa, a citizenship, or one of them together with where they live: left to the person, whatever line is quoted', async () => {
  for (const label of ['Are you legally allowed to work in Switzerland?', 'Are you a Swiss citizen?', 'Do you live in Switzerland and hold a work permit?'])
    assert.deepEqual((await fill({ use: 'propose', fact: 'none' }, { label })).got, [['Yes', 'propose']], label);
  assert.match(FACT_RULE, /the home settles only where they live, never a permit, a visa, a citizenship, a legal or permanent residency status or the right to work/);
  assert.match(FACT_RULE, /when one question asks both, it is always a proposal/);
});

test('the ask says the job\'s place when the store has it, and nothing when it does not', async () => {
  assert.match((await fill({}, { location: 'Lausanne, Switzerland' })).job, /Engineer at Northwind\nPlace: Lausanne, Switzerland\n/);
  assert.doesNotMatch((await fill({})).job, /Place:/);
  assert.equal(summary({ url: '', properties: { Location: { rich_text: [{ plain_text: 'Lausanne' }] } } }).location, 'Lausanne');
});
