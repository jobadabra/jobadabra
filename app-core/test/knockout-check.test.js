// Guard: safety — an answer an employer can reject on by itself (work permit, sponsorship, a licence, a language) is typed only when a second reading of what the person saved agrees with it.
// Why (A71, 21 Dec 2026, seen live): "Do you have the Right to Work in France?" was filled "No", sure, while the answer's own note ended "the answer is 'Yes'" and the profile said EU / EEA: yes, freely.
// Made-up people and forms; a fake model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANSWER_SCHEMA_FOR_TESTS, answerForm } from '../src/extension.js';
import worker from '../src/index.js';

const LABEL = 'Do you have the Right to Work in France?', LINE = 'EU / EEA + Switzerland: yes, freely';
const field = { field: 'q', label: LABEL, type: 'radio', options: ['Yes', 'No'], required: true };
const reply = (body, usage = { billing: 'subscription' }) => ({ stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(body) }] });
const said = (over) => ({ field: 'q', note: '', value: 'No', confidence: 'high', category: 'knockout', use: 'fill', fact: 'work_permit', link_box: 'none', declares: 'none', source: '', ...over });
/** `verdict`: what the second reading says ({says, line}), an error, or 'silent'. */
async function fill(answer, verdict = { says: 'agrees', line: LINE }, { asked = field, env = {}, test: testing = false, job = null, page = '' } = {}) {
  const checks = [], traces = [];
  const client = { messages: { create: async (request) => {
    if (request.output_config.format.schema.properties.answers) return reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: [answer] });
    checks.push(request);
    if (verdict instanceof Error) throw verdict;
    return reply(verdict === 'no list' ? { other: 1 } : { verdicts: verdict === 'silent' ? [] : JSON.parse(request.messages[0].content).answers.map(({ id }) => ({ id, place: 'named', ...verdict })) });
  } } };
  const { answers } = await answerForm({ PROFILE_TEXT: `# Alex Doe\n- ${LINE}\n- Languages: English C2`, ANSWERS_TEXT: '- Driving licence: (guess)', CV_FACTS_TEXT: '', store: { findJob: async () => job, kit: async () => null }, onAnswer: (trace) => traces.push(trace), ...env },
    { url: 'https://forms.example.test/a', fields: [asked], page_text: page, test: testing }, client);
  return { answer: answers.find((a) => a.field === 'q'), checks, counts: traces[0].knockouts };
}

test('the saved line says the opposite: nothing is typed and the wrong answer is not even suggested; the person is asked', async () => {
  const { answer, checks } = await fill(said(), { says: 'contradicts', line: LINE });
  assert.deepEqual([answer.value, answer.use, answer.declares], ['', 'kind', 'held']);
  const sent = JSON.parse(checks[0].messages[0].content);
  assert.deepEqual(sent.answers, [{ id: 0, question: LABEL, options: ['Yes', 'No'], answer: 'No' }]);
  assert.ok(sent.saved.includes(LINE) && !sent.saved.some((line) => line.includes('Driving licence')), 'every saved line, never one the app guessed');
});

test('the saved line agrees: the answer is typed as before', async () => {
  const { answer, checks } = await fill(said({ value: 'Yes' }));
  assert.deepEqual([answer.value, answer.use, checks.length], ['Yes', 'fill', 1]);
});

test('unsure, a line nobody saved, a busy or a silent AI: shown for the person to confirm, never typed', async () => {
  for (const verdict of [{ says: 'unsure', line: '' }, { says: 'agrees', line: 'France: yes, citizen' }, { says: 'agrees', line: 'yes' }, new Error('busy'), 'silent']) {
    const { answer } = await fill(said({ value: 'Yes' }), verdict);
    assert.deepEqual([answer.value, answer.use], ['Yes', 'propose'], JSON.stringify(verdict));
  }
});

test('a permit question is read twice whatever kind the first reading gave it, and in any control', async () => {
  for (const over of [{ category: 'normal' }, { category: 'legal' }, { fact: 'sponsorship', category: 'normal' }]) {
    assert.deepEqual([(await fill(said(over), { says: 'contradicts', line: LINE })).answer.use], ['kind'], JSON.stringify(over));
  }
  for (const [type, value] of [['checkbox', 'unchecked'], ['combobox', 'No'], ['text', 'No']]) {
    const { options, ...bare } = field;
    assert.equal((await fill(said({ value }), { says: 'contradicts', line: LINE }, { asked: { ...bare, type } })).answer.value, '', type);
  }
});

test('no later rule types an answer the second reading did not agree with, whatever kind the first reading gave it (Codex review on #5080)', async () => {
  for (const fact of ['work_permit', 'sponsorship']) for (const category of ['normal', 'legal', 'preference']) for (const confidence of ['high', 'medium']) {
    const { answer } = await fill(said({ value: 'Yes', fact, category, confidence }), { says: 'unsure', line: '' });
    assert.deepEqual([answer.value, answer.use, answer.guess], ['Yes', 'propose', undefined], `${fact} ${category} ${confidence}`);
  }
  const { answer, checks } = await fill(said({ value: 'Yes', category: 'normal', use: 'propose' }));
  assert.deepEqual([answer.use, checks.length], ['propose', 0], 'one the first reading only suggested is not typed as a guess either');
});

test('the second reading knows where the job is: its place, or the posting when no place is known (Codex review on #5080)', async () => {
  const sent = async (options) => JSON.parse((await fill(said({ value: 'Yes' }), undefined, options)).checks[0].messages[0].content).job;
  assert.deepEqual(await sent({ job: { title: 'Engineer', company: 'Acme', location: 'Lyon, France', url: 'https://forms.example.test/a' }, page: 'A long posting' }), { title: 'Engineer', place: 'Lyon, France' });
  assert.deepEqual(await sent({ page: 'Our office is in Lyon.' }), { title: '', posting: 'Our office is in Lyon.' });
});

test('an ordinary answer, one already only suggested, and test mode cost no second reading', async () => {
  for (const over of [{ category: 'normal', fact: 'other_saved' }, { use: 'propose' }, { fact: 'none' }]) assert.equal((await fill(said(over))).checks.length, 0, JSON.stringify(over));
  assert.equal((await fill(said(), undefined, { test: true })).checks.length, 0, 'test mode invents by design');
});

test('the endings are counted apart, and a form with no knockout counts nothing', async () => {
  const none = { agrees: 0, contradicts: 0, unsure: 0, unnamed: 0, noReply: 0 };
  for (const [verdict, ending] of [[{ says: 'agrees', line: LINE }, 'agrees'], [{ says: 'contradicts', line: LINE }, 'contradicts'], [{ says: 'agrees', line: 'never saved line' }, 'unsure'], [new Error('busy'), 'noReply'], ['silent', 'noReply'], ['no list', 'noReply']]) {
    assert.deepEqual((await fill(said(), verdict)).counts, { ...none, [ending]: 1 }, ending);
  }
  assert.equal((await fill(said({ category: 'normal', fact: 'other_saved' }))).counts, undefined);
});

test('the first reading gives its reason before its answer', () => {
  const keys = Object.keys(ANSWER_SCHEMA_FOR_TESTS.properties.answers.items.properties);
  assert.ok(keys.indexOf('note') < keys.indexOf('value'), keys.join(', '));
});

// The other ways in: a form put back after a restart, and "Fill it again". `kept`: what the app kept of the question; the check's verdict goes back into it, as desktop/lib/kept-forms.js does.
async function reopen(kept, { first = said({ value: 'Yes' }), says = 'agrees', ai = true } = {}) {
  const calls = { form: 0, check: 0 };
  const aiClient = { messages: { create: async (request) => {
    if (request.output_config.format.schema.properties.answers) { calls.form += 1; return reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: [first] }); }
    calls.check += 1;
    return reply({ verdicts: JSON.parse(request.messages[0].content).answers.map(({ id }) => ({ id, line: LINE, place: 'named', says })) });
  } } };
  const env = { EXTENSION_TOKEN: 'ext-secret', ...(ai ? { aiClient } : {}), PROFILE_TEXT: `- ${LINE}`, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: { findJob: async () => null },
    nightAnswers: (url, fields) => ({ answers: [{ ...kept, field: 'q' }], rest: fields.filter((f) => f.field !== 'q') }), onKeptChecked: (url, checked) => { for (const each of checked) { delete kept.recheck; Object.assign(kept, each.answer); } } };
  const response = await worker.fetch(new Request('https://bot.test/extension/answer', { method: 'POST', headers: { Authorization: 'Bearer ext-secret', 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://forms.example.test/a', fields: [field] }) }), env, {});
  const { answers } = await response.json();
  return { answer: answers.find((a) => a.field === 'q'), calls };
}
const older = (over) => ({ value: 'No', use: 'fill', confidence: 'high', category: 'normal', declares: 'none', recheck: 'k', ...over });

test('an answer an older build kept is read twice once, then trusted: the next fill asks nothing and waits for nothing', async () => {
  const kept = older({ value: 'Yes' }), first = await reopen(kept);
  assert.deepEqual([first.answer.value, first.answer.use, first.calls], ['Yes', 'fill', { form: 1, check: 1 }]);
  assert.equal(kept.declares, 'settled');
  const again = await reopen(kept);
  assert.deepEqual([again.answer.value, again.answer.use, again.calls], ['Yes', 'fill', { form: 0, check: 0 }]);
});

test('a wrong one an older build kept is never typed back: another answer is offered, a contradicted one leaves the question open', async () => {
  const offered = await reopen(older());
  assert.deepEqual([offered.answer.value, offered.answer.use], ['Yes', 'propose']);
  const kept = older(), open = await reopen(kept, { first: said(), says: 'contradicts' });
  assert.deepEqual([open.answer.value, open.answer.use === 'fill', kept.value], ['', false, '']);
  const off = await reopen(older(), { ai: false });
  assert.deepEqual([off.answer.value, off.answer.use], ['No', 'propose'], 'no AI to read it: shown, not typed');
});

test('the person\'s own answer is never questioned or replaced, whatever the saved lines say', async () => {
  const { answer, calls } = await reopen(older({ mine: true }), { says: 'contradicts' });
  assert.deepEqual([answer.value, answer.use, calls], ['No', 'fill', { form: 0, check: 0 }]);
});

// Why (A86, 21 Dec 2026, met live on 0.9.82): a job in Berlin was answered "No", sure. The profile said EU / EEA: yes, freely; the "No" rested on an answer saved from a form for a job in London,
// "… in the location of the role?: No", which names no place, and the second reading agreed with it.
const THAT = { ...field, label: 'Do you have work authorization to work in that country?' }, LOOSE = 'Are you legally authorized to work in the location of the role?: No';
const berlin = { title: 'Engineer', company: 'Acme', location: 'Berlin, Germany', url: 'https://forms.example.test/a' };
const withLoose = { PROFILE_TEXT: `# Alex Doe\n- ${LINE}\n- ${LOOSE}` };

test('a saved answer that names no place decides nothing for another job: the person is asked, "No" is neither typed nor suggested (A86)', async () => {
  for (const says of ['agrees', 'contradicts', 'unsure']) {
    const { answer, counts } = await fill(said({ source: LOOSE }), { says, line: LOOSE, place: 'unnamed' }, { asked: THAT, env: withLoose, job: berlin });
    assert.deepEqual([answer.value, answer.use, counts.unnamed], ['', 'kind', 1], says);
  }
});

test('the same words given for this very job do decide it', async () => {
  const [question, answer] = ['Are you legally authorized to work in the location of the role?', 'No'];
  const store = { findJob: async () => ({ ...berlin, id: 'j1' }), kit: async () => null, jobAnswers: async () => [{ question, answer }] };
  const { answer: got } = await fill(said({ source: LOOSE }), { says: 'agrees', line: LOOSE, place: 'unnamed' }, { asked: THAT, env: { ...withLoose, store } });
  assert.deepEqual([got.value, got.use], ['No', 'fill']);
});

test('a reading that does not say where the line holds is not an agreement', async () => {
  const { answer } = await fill(said({ value: 'Yes' }), { says: 'agrees', line: LINE, place: undefined });
  assert.deepEqual([answer.value, answer.use], ['Yes', 'propose']);
});
