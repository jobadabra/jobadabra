// A240 (23 Dec 2026): who the person is (age, gender, origin, ...) is only ever the form's decline option or something they saved. Fictional forms, a stand-in AI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerRoute } from '../src/answer-route.js';
import { DEMOGRAPHIC_INSTRUCTIONS } from '../src/demographic-check.js';
import { answerContext, answerForm } from '../src/extension.js';
import { kitForForm } from '../src/kit-dates.js';

const reply = (body) => ({ stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify(body) }] });
const demo = (field, value) => ({ field, note: '', value, confidence: 'high', category: 'demographic', use: 'fill', fact: 'none', link_box: 'none', declares: 'none', source: '' });
const env = (extra = {}) => ({ PROFILE_TEXT: '# Alex Doe', ANSWERS_TEXT: '', CV_FACTS_TEXT: '', store: { findJob: async () => null, kit: async () => null }, ...extra });
// `verdicts`: what the second reading says, per asked answer; null: it fails.
function ai(answers, verdicts) {
  const seen = [];
  return { seen, messages: { create: async (request) => {
    if (request.system !== DEMOGRAPHIC_INSTRUCTIONS) return reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers });
    const asked = JSON.parse(request.messages[0].content);
    seen.push(asked);
    if (!verdicts) throw new Error('busy');
    return reply({ verdicts: asked.answers.map((a, i) => ({ id: a.id, line: '', says: 'neither', ...verdicts[i] })) });
  } } };
}
const fill = async (fields, client, extra = {}) => {
  const trace = [];
  const out = await answerForm(env({ onAnswer: (t) => trace.push(t), ...extra }), { url: 'https://forms.example.test/a', fields }, client);
  return { out, trace: trace[0], typed: Object.fromEntries(out.answers.filter((a) => a.value !== '').map((a) => [a.field, a.value])),
    left: out.answers.filter((a) => a.use === 'kind' && a.category === 'demographic').map((a) => a.field) };
};
const AGE = { field: 'age', label: 'What is your current age?', type: 'radio', options: ['Under 30', '30-39', 'Prefer not to say'] };
const GENDER = { field: 'gender', label: 'Gender', type: 'radio', options: ['Man', 'Woman'] };

test('a guess is left to the person, with a decline option and without one', async () => {
  const { typed, left, trace } = await fill([AGE, GENDER], ai([demo('age', '30-39'), demo('gender', 'Man')], [{ says: 'neither' }, { says: 'neither' }]));
  assert.deepEqual(typed, {});
  assert.deepEqual(left, ['age', 'gender']);
  assert.deepEqual(trace.demographics, ['age:left to the person', 'gender:left to the person']);
  assert.ok(!JSON.stringify(trace.demographics).includes('30-39'), 'the log never holds the value');
});

test('the decline option is typed, in any language, one call for the whole form', async () => {
  const sex = { field: 'sex', label: 'Geschlecht', type: 'radio', options: ['Mann', 'Frau', 'Keine Angabe'] };
  const client = ai([demo('age', 'Prefer not to say'), demo('sex', 'Keine Angabe')], [{ says: 'decline' }, { says: 'decline' }]);
  const { typed, trace } = await fill([AGE, sex], client);
  assert.deepEqual(typed, { age: 'Prefer not to say', sex: 'Keine Angabe' });
  assert.equal(client.seen.length, 1);
  assert.deepEqual(trace.demographics, ['age:declined', 'sex:declined']);
});

test('a "decline" that is not one of the options is not typed', async () => {
  const { typed } = await fill([AGE], ai([demo('age', 'Rather not')], [{ says: 'decline' }]));
  assert.deepEqual(typed, {});
});

test('a checkbox group: a guess is left, the decline is typed', async () => {
  const group = { field: 'eth', label: 'Which ethnicity do you identify with?', type: 'checkbox-group', options: ['Asian', 'White', 'I prefer not to say'] };
  assert.deepEqual((await fill([group], ai([demo('eth', 'White')], [{ says: 'neither' }]))).typed, {});
  assert.deepEqual((await fill([group], ai([demo('eth', 'I prefer not to say')], [{ says: 'decline' }]))).typed, { eth: 'I prefer not to say' });
});

test('a saved answer fills; "saved" that names no saved line does not', async () => {
  const saved = { PROFILE_TEXT: '# Alex Doe\n- Gender identity: Woman' };
  assert.deepEqual((await fill([GENDER], ai([demo('gender', 'Woman')], [{ says: 'saved', line: 'Gender identity: Woman' }]), saved)).typed, { gender: 'Woman' });
  assert.deepEqual((await fill([GENDER], ai([demo('gender', 'Woman')], [{ says: 'saved', line: 'Gender identity: Woman' }]))).typed, {});
});

test('lines as the Profile writes them, with their kind marks, still fill a form that words it differently', async () => {
  const PROFILE_TEXT = '## Application form answers\n- Age bracket: 30–39 [pick one: Under 30 | 30–39 | 40+]\n- Transgender: No [pick one: Yes | No]';
  const fields = [{ ...AGE }, { field: 'trans', label: 'Do you identify as transgender?', type: 'radio', options: ['Yes', 'No'] }];
  // The model may copy the whole line or only its own words, without the mark.
  const { typed } = await fill(fields, ai([demo('age', '30-39'), demo('trans', 'No')],
    [{ says: 'saved', line: 'Age bracket: 30–39 [pick one: Under 30 | 30–39 | 40+]' }, { says: 'saved', line: 'Transgender: No' }]), { PROFILE_TEXT });
  assert.deepEqual(typed, { age: '30-39', trans: 'No' });
});

test('a second reading that fails or says nothing leaves it to the person', async () => {
  assert.deepEqual((await fill([AGE], ai([demo('age', 'Prefer not to say')], null))).typed, {});
  assert.deepEqual((await fill([AGE], ai([demo('age', 'Prefer not to say')], []))).typed, {});
});

test('no second call for a form with no such answer', async () => {
  const client = ai([{ ...demo('n', 'Alex'), category: 'contact', fact: 'contact', source: '# Alex Doe' }], []);
  await fill([{ field: 'n', label: 'Name', type: 'text' }], client);
  assert.equal(client.seen.length, 0);
});

test('a trait the first call called "normal" is read too, and left when nothing saved states it', async () => {
  const normal = (field, value) => ({ ...demo(field, value), category: 'normal' });
  const { typed, left } = await fill([AGE, { field: 'on', label: 'Can you join on-call?', type: 'radio', options: ['Yes', 'No'] }],
    ai([normal('age', '30-39'), normal('on', 'Yes')], [{ personal: true }, { personal: false }]));
  assert.deepEqual(typed, { on: 'Yes' });
  assert.deepEqual(left, ['age']);
});

test('with no second reading a guess is shown, never typed', async () => {
  const { typed, out } = await fill([AGE], ai([{ ...demo('age', '30-39'), category: 'normal' }], null));
  assert.deepEqual(typed.age && out.answers.find((a) => a.field === 'age').use, 'propose');
});

test('a restored answer from an earlier fill is checked again; the person’s own is not', async () => {
  const client = ai([], [{ says: 'neither' }]);
  const kept = { answers: [{ ...demo('gender', 'Man') }, { ...demo('age', '30-39'), mine: true }], rest: [] };
  const said = [];
  const body = await answerRoute(env({ nightAnswers: () => kept, onNightAnswers: (c) => said.push(c) }), { url: 'https://forms.example.test/a', fields: [GENDER, AGE] },
    { answerForm, answerContext, json: (value) => value, clientFor: () => client });
  assert.deepEqual(body.answers.map((a) => [a.field, a.value, a.use]).sort(), [['age', '30-39', 'fill'], ['gender', '', 'kind']]);
  assert.equal(client.seen[0].answers.length, 1);
  assert.deepEqual(said[0].demographics, ['gender:left to the person']);
});

test('a checked answer comes back with no AI call, until its saved line changes', async () => {
  const lines = 'Gender identity: Woman';
  const kept = { answers: [{ ...demo('gender', 'Woman'), proven: lines }, { ...demo('age', 'Prefer not to say'), proven: 'decline' }], rest: [] };
  const open = async (PROFILE_TEXT, client) => (await answerRoute(env({ PROFILE_TEXT, nightAnswers: () => kept }), { url: 'https://forms.example.test/a', fields: [GENDER, AGE] },
    { answerForm, answerContext, json: (value) => value, clientFor: () => client })).answers.map((a) => [a.field, a.value]).sort();
  const client = ai([], [{ says: 'neither' }]);
  assert.deepEqual(await open(`- ${lines}`, client), [['age', 'Prefer not to say'], ['gender', 'Woman']]);
  assert.equal(client.seen.length, 0);
  assert.deepEqual(await open('- Gender identity: Man', client), [['age', 'Prefer not to say'], ['gender', '']]);
  assert.equal(client.seen.length, 1);
});

test('a drafted answer about who the person is never types itself', () => {
  const kit = { answers: [{ field: 'g', question: 'Gender', answer: 'Man', category: 'demographic' }, { field: 'q', question: 'Why us?', answer: 'Because', category: 'normal' }] };
  assert.deepEqual(kitForForm(kit, Date.parse('2026-12-23')).answers.map((a) => a.field), ['q']);
});

test('the second reading is told every private topic counts as who the person is', () => {
  const list = DEMOGRAPHIC_INSTRUCTIONS.split('\n').find(line => line.startsWith('- personal:'));
  for (const topic of ['health', 'disability', 'ethnicity', 'religion', 'philosophical beliefs', 'sexual orientation', 'sex life', 'political opinions', 'trade-union membership', 'criminal record', 'genetic', 'biometric'])
    assert.ok(list.includes(topic), topic);
});
