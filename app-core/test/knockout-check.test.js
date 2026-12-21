// Guard: safety — an answer an employer can reject on by itself (a licence, a language) is typed only when a second reading of what the person saved agrees with it.
// Why (A71, 21 Dec 2026, seen live): "Do you have the Right to Work in France?" was filled "No", sure, while the answer's own note ended "the answer is 'Yes'" and the profile said EU / EEA: yes, freely.
// Made-up people and forms; a fake model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANSWER_SCHEMA_FOR_TESTS, answerForm } from '../src/extension.js';
import worker from '../src/index.js';

const LABEL = 'Do you hold a forklift licence?', LINE = 'Forklift licence: yes, category 2';
const field = { field: 'q', label: LABEL, type: 'radio', options: ['Yes', 'No'], required: true };
const reply = (body, usage = { billing: 'subscription' }) => ({ stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(body) }] });
const said = (over) => ({ field: 'q', note: '', value: 'No', confidence: 'high', category: 'knockout', use: 'fill', fact: 'other_saved', link_box: 'none', declares: 'none', source: '', ...over });
/** `verdict`: what the second reading says ({says, line}), an error, or 'silent'. */
async function fill(answer, verdict = { says: 'agrees', line: LINE }, { asked = field, env = {}, test: testing = false, job = null, page = '' } = {}) {
  const checks = [], traces = [];
  const client = { messages: { create: async (request) => {
    if (request.output_config.format.schema.properties.answers) return reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: [answer] });
    checks.push(request);
    if (verdict instanceof Error) throw verdict;
    return reply(verdict === 'no list' ? { other: 1 } : { verdicts: verdict === 'silent' ? [] : JSON.parse(request.messages[0].content).answers.map(({ id }) => ({ id, ...verdict })) });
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

test('a licence question is read twice in any control', async () => {
  for (const [type, value] of [['checkbox', 'unchecked'], ['combobox', 'No'], ['text', 'No']]) {
    const { options, ...bare } = field;
    assert.equal((await fill(said({ value }), { says: 'contradicts', line: LINE }, { asked: { ...bare, type } })).answer.value, '', type);
  }
  const { answer, checks } = await fill(said({ value: 'Yes', use: 'propose' }));
  assert.deepEqual([answer.use, checks.length], ['propose', 0], 'one the first reading only suggested is not typed as a guess either');
});

test('a right-to-work or sponsorship answer is never read here: the code answers it from the table (work-answer.js)', async () => {
  for (const fact of ['work_permit', 'sponsorship']) {
    const { answer, checks } = await fill(said({ fact }));
    assert.deepEqual([answer.value, answer.use, checks.length], ['', 'kind', 0], 'no reading of the question and no table: the person is asked');
  }
});

test('the second reading knows where the job is: its place, or the posting when no place is known (Codex review on #5080)', async () => {
  const sent = async (options) => JSON.parse((await fill(said({ value: 'Yes' }), undefined, options)).checks[0].messages[0].content).job;
  assert.deepEqual(await sent({ job: { title: 'Engineer', company: 'Acme', location: 'Lyon, France', url: 'https://forms.example.test/a' }, page: 'A long posting' }), { title: 'Engineer', place: 'Lyon, France' });
  assert.deepEqual(await sent({ page: 'Our office is in Lyon.' }), { title: '', posting: 'Our office is in Lyon.' });
});

test('an ordinary answer, one already only suggested, and test mode cost no second reading', async () => {
  for (const over of [{ category: 'normal' }, { use: 'propose' }, { fact: 'none' }]) assert.equal((await fill(said(over))).checks.length, 0, JSON.stringify(over));
  assert.equal((await fill(said(), undefined, { test: true })).checks.length, 0, 'test mode invents by design');
});

test('the endings are counted apart, and a form with no knockout counts nothing', async () => {
  const none = { agrees: 0, contradicts: 0, unsure: 0, noReply: 0 };
  for (const [verdict, ending] of [[{ says: 'agrees', line: LINE }, 'agrees'], [{ says: 'contradicts', line: LINE }, 'contradicts'], [{ says: 'agrees', line: 'never saved line' }, 'unsure'], [new Error('busy'), 'noReply'], ['silent', 'noReply'], ['no list', 'noReply']]) {
    assert.deepEqual((await fill(said(), verdict)).counts, { ...none, [ending]: 1 }, ending);
  }
  assert.equal((await fill(said({ category: 'normal' }))).counts, undefined);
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
    return reply({ verdicts: JSON.parse(request.messages[0].content).answers.map(({ id }) => ({ id, line: LINE, says })) });
  } } };
  const env = { EXTENSION_TOKEN: 'ext-secret', ...(ai ? { aiClient } : {}), PROFILE_TEXT: `- ${LINE}`, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: { findJob: async () => null },
    nightAnswers: (url, fields) => ({ answers: [{ ...kept, field: 'q' }], rest: fields.filter((f) => f.field !== 'q') }), onKeptChecked: (url, checked) => { for (const each of checked) { delete kept.recheck; Object.assign(kept, each.answer); } } };
  const response = await worker.fetch(new Request('https://bot.test/extension/answer', { method: 'POST', headers: { Authorization: 'Bearer ext-secret', 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://forms.example.test/a', fields: [field] }) }), env, {});
  const { answers } = await response.json();
  return { answer: answers.find((a) => a.field === 'q'), calls };
}
const older = (over) => ({ value: 'No', use: 'fill', confidence: 'high', category: 'knockout', declares: 'none', recheck: 'k', ...over });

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
