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
// What a second reading was asked about: the home reading sends the list itself (declared-facts.js), the knockout reading puts it beside the saved lines.
const askedIn = (request) => { const sent = JSON.parse(request.messages[0].content); return sent.answers || sent; };
/** `verdict`: what the second reading says ({says, line}), an error, or 'silent'. */
async function fill(answer, verdict = { says: 'agrees', line: LINE }, { asked = field, env = {}, test: testing = false, job = null, page = '' } = {}) {
  const checks = [], traces = [];
  const client = { messages: { create: async (request) => {
    if (request.output_config.format.schema.properties.answers) return reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: [answer] });
    checks.push(request);
    if (verdict instanceof Error) throw verdict;
    return reply(verdict === 'no list' ? { other: 1 } : { verdicts: verdict === 'silent' ? [] : askedIn(request).map(({ id }) => ({ id, ...verdict })) });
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

// Owner, 23 Dec 2026 ("Yes, saved facts only"): a knock-out on where the person lives or on relocation is typed when a saved fact gives the answer and the second reading agrees, even when the
// first reading only suggested it. Every other suggested knock-out stays a suggestion.
const MOVE = { field: 'q', label: 'Are you willing to relocate to Exampleville?', type: 'radio', options: ['Yes', 'No'], required: true };
const MOVE_LINE = 'Open to relocating to Exampleville: yes';
const HOME = { field: 'q', label: 'Are you currently living in Exampleland?', type: 'radio', options: ['Yes', 'No'], required: true };
const HOME_LINE = 'I live in Sampletown, Exampleland';
const saved = (line) => ({ PROFILE_TEXT: `# Alex Doe\n- ${line}` });
const moved = (over) => said({ value: 'Yes', use: 'propose', fact: 'relocation', source: MOVE_LINE, ...over });
const homed = (over) => said({ value: 'Yes', use: 'propose', fact: 'home_location', source: HOME_LINE, ...over });

test('a suggested relocation answer is typed when the second reading agrees on a saved line', async () => {
  const { answer, checks } = await fill(moved(), { says: 'agrees', line: MOVE_LINE }, { asked: MOVE, env: saved(MOVE_LINE) });
  assert.deepEqual([answer.value, answer.use, checks.length], ['Yes', 'fill', 1]);
});

test('relocation: no saved line, an unsure reading or no reply leaves it suggested; a contradicting line asks the person', async () => {
  for (const [verdict, line] of [[{ says: 'agrees', line: MOVE_LINE }, 'Languages: English C2'], [{ says: 'unsure', line: MOVE_LINE }, MOVE_LINE], ['silent', MOVE_LINE], [new Error('busy'), MOVE_LINE]]) {
    const { answer } = await fill(moved(), verdict, { asked: MOVE, env: saved(line) });
    assert.deepEqual([answer.value, answer.use], ['Yes', 'propose'], JSON.stringify([String(verdict), line]));
  }
  const { answer } = await fill(moved(), { says: 'contradicts', line: MOVE_LINE }, { asked: MOVE, env: saved(MOVE_LINE) });
  assert.deepEqual([answer.value, answer.declares], ['', 'held']);
});

test('relocation asked in the negative: the second reading gets the question word for word and its answer', async () => {
  const label = 'Are you NOT willing to relocate to Exampleville?';
  const { answer, checks } = await fill(moved(), { says: 'contradicts', line: MOVE_LINE }, { asked: { ...MOVE, label }, env: saved(MOVE_LINE) });
  assert.equal(answer.value, '');
  assert.deepEqual(JSON.parse(checks[0].messages[0].content).answers, [{ id: 0, question: label, options: ['Yes', 'No'], answer: 'Yes' }]);
});

test('a suggested answer about where the person lives is typed when the second reading says the saved line states it', async () => {
  const { answer, checks } = await fill(homed(), { states: 'yes' }, { asked: HOME, env: saved(HOME_LINE) });
  assert.deepEqual([answer.value, answer.use, checks.length], ['Yes', 'fill', 1]);
});

test('residence: a line nobody saved, a reading that does not state it, or no reply leaves it suggested', async () => {
  for (const [verdict, source] of [[{ states: 'yes' }, 'I live in Otherville, Elsewhere'], [{ states: 'yes' }, ''], [{ states: 'no' }, HOME_LINE], [{ states: 'unsure' }, HOME_LINE], ['silent', HOME_LINE]]) {
    const { answer } = await fill(homed({ source }), verdict, { asked: HOME, env: saved(HOME_LINE) });
    assert.deepEqual([answer.value, answer.use], ['Yes', 'propose'], JSON.stringify([verdict, source]));
  }
});

test('a guess about home or a move (no saved fact) is never typed, and no other suggested knock-out is promoted', async () => {
  for (const over of [{ fact: 'none' }, { fact: 'other_saved' }, { fact: 'start_date' }]) {
    const { answer, checks } = await fill(moved(over), { says: 'agrees', line: MOVE_LINE }, { asked: MOVE, env: saved(MOVE_LINE) });
    assert.deepEqual([answer.use, checks.length], ['propose', 0], over.fact);
  }
});

// Seen live 16 Dec 2026, before the saved-home rule (#5007): "do you live in <region>?" came back empty beside a saved home. A stated yes/no about a region is typed.
test('a yes/no about living in a region is typed from the saved home', async () => {
  const asked = { ...HOME, label: 'Are you currently residing in Europe?' };
  const { answer } = await fill(homed({ use: 'fill' }), { states: 'yes' }, { asked, env: saved(HOME_LINE) });
  assert.deepEqual([answer.value, answer.use], ['Yes', 'fill']);
});

// Owner, 23 Dec 2026: saved office days are reused, and a question that differs in a way that matters (another city, more days) is still asked: a second reading says which.
test('an office-days answer is read a second time: typed when the saved line covers it, asked when it does not', async () => {
  const OFFICE = { field: 'q', label: 'Can you work from our Exampleville office 4 days a week?', type: 'radio', options: ['Yes', 'No'], required: true };
  const LINE_3 = 'Office 3 days a week, Exampleville: Yes';
  const office = () => said({ value: 'Yes', category: 'office_commitment', fact: 'office_commitment', source: LINE_3 });
  const covered = await fill(office(), { says: 'agrees', line: LINE_3 }, { asked: OFFICE, env: saved(LINE_3) });
  assert.deepEqual([covered.answer.value, covered.answer.use, covered.checks.length], ['Yes', 'fill', 1]);
  const more = await fill(office(), { says: 'contradicts', line: LINE_3 }, { asked: OFFICE, env: saved(LINE_3) });
  assert.deepEqual([more.answer.value, more.answer.declares], ['', 'held']);
});

// What the model is told and given for fewer days than saved (how a real model judges it is not measured).
test('the second reading is told that saved office days cover fewer days there, never more or another place', async () => {
  const { KNOCKOUT_INSTRUCTIONS } = await import('../src/knockout-check.js');
  assert.match(KNOCKOUT_INSTRUCTIONS, /leads to yes for fewer days in that same place; it never decides more days or another place/);
  const two = { field: 'q', label: 'Can you work from our Exampleville office 2 days a week?', type: 'radio', options: ['Yes', 'No'], required: true };
  const line = 'Office 3 days a week, Exampleville: Yes';
  const { answer, checks } = await fill(said({ value: 'Yes', category: 'office_commitment', fact: 'office_commitment', source: line }), { says: 'agrees', line }, { asked: two, env: saved(line) });
  assert.deepEqual([answer.value, answer.use], ['Yes', 'fill']);
  assert.match(checks[0].messages[0].content, /2 days a week[^]*3 days a week|3 days a week[^]*2 days a week/);
});

test('how they heard of the job: the recorded source is a line of its own to judge by, only for that question; an answer that means another place is not typed', async () => {
  const { settleKnockouts: settle } = await import('../src/knockout-check.js');
  const fields = [{ field: 'heard', label: 'How did you hear about us?', type: 'select', options: ['LinkedIn', 'Job board'] }, { field: 'lic', label: 'Do you hold a driving licence?', type: 'select', options: ['Yes', 'No'] }];
  const VIA = 'This job was found via: Example Board', saved = ['Driving licence: yes'];
  const heard = (value) => ({ field: 'heard', value, use: 'fill', fact: 'job_source', category: 'normal', first_heard: true, declares: 'none' });
  const run = async (answers, line, says, via = 'Example Board') => {
    let sent; const client = { messages: { create: async (args) => { sent = JSON.parse(args.messages[0].content); return { content: [{ type: 'text', text: JSON.stringify({ verdicts: sent.answers.map(({ id }) => ({ id, line, says })) }) }] }; } } };
    return { sent, ...(await settle(answers, { fields, lines: saved, via, client })), get asked() { return sent; } };
  };
  const right = await run([heard('Job board')], VIA, 'agrees');
  assert.deepEqual([right.asked.saved, right.answers[0].agreed], [[...saved, VIA], true]);
  assert.notEqual((await run([heard('LinkedIn')], VIA, 'contradicts')).answers[0].value, 'LinkedIn');
  assert.equal((await run([heard('Job board')], VIA, 'agrees', '')).answers[0].agreed, undefined, 'no recorded source: that line is not one');
  // An answer that names the source rests on no second call, whatever that call would say or if it fails.
  const named = [heard('Example Board (job board)')], never = { messages: { create: () => assert.fail('not asked') } };
  assert.deepEqual((await settle(named, { fields, lines: saved, via: 'Example Board', client: never })).answers, named);
  const busy = await settle([heard('Job board')], { fields, lines: saved, via: 'Example Board', client: { messages: { create: async () => { throw new Error('busy'); } } } });
  assert.equal(busy.answers[0].use, 'propose', 'one that only means it waits for that reading');
  const other = await run([{ field: 'lic', value: 'Yes', use: 'fill', fact: 'license', category: 'knockout', declares: 'none' }], saved[0], 'agrees');
  assert.deepEqual(other.asked.saved, saved, 'another question never sees it');
});
