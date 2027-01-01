// Guard: safety — a declaration about the person (public official, conflict of interest, criminal record, sanctions, a relative at the company, an agreement that binds them) is written
// only when a line the person saved states it: the AI quotes the line, the code finds it, a second short question confirms it says this answer. Anything else is left for the person.
// Why (20 Dec 2026): a required public-official question was answered on 4 jobs with nothing saved, because any fact name the AI gave was believed. Made-up people and forms; a fake model.
import { notPersonal } from './helpers/knockout-agrees.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerForm } from '../src/extension.js';
import worker from '../src/index.js';
import { DECLARES_RULE, savedLines } from '../src/declared-facts.js';

const LABEL = 'Are you, or were you in the last 5 years, a public official?';
const TYPES = {
  tick: { type: 'checkbox', value: 'checked', saved: 'Public official in the last 5 years: Yes' },
  radio: { type: 'radio', options: ['Yes', 'No'], value: 'No', saved: 'Public official in the last 5 years: No' },
  menu: { type: 'select', options: ['Yes', 'No'], value: 'No', saved: 'Public official in the last 5 years: No' },
  'custom menu': { type: 'combobox', value: 'No', saved: 'Public official in the last 5 years: No' },
  text: { type: 'text', value: 'No', saved: 'Public official in the last 5 years: No' },
};
const fieldOf = (kind, label = LABEL) => ({ field: 'q', label, type: TYPES[kind].type, required: true, ...(TYPES[kind].options ? { options: TYPES[kind].options } : {}) });
const reply = (body) => ({ stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify(body) }] });
const said = (over) => ({ field: 'q', value: 'No', confidence: 'high', note: '', category: 'knockout', use: 'fill', fact: 'other_saved', link_box: 'none', declares: 'person', source: '', ...over });
// The model: the form's answers first; the line check (its own schema) gets `states` ('yes' | 'no' | 'unsure'), an error, or junk.
function model(answers, states = 'yes') {
  const calls = { form: 0, formRequests: [], check: [] };
  return { calls, client: { messages: { create: async (request) => {
    if (!request.output_config.format.schema.properties.verdicts) { calls.form++; calls.formRequests.push(request); return reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers }); }
    if (request.output_config.format.schema.properties.verdicts.items.properties.personal) return notPersonal(request);
    if (request.output_config.format.schema.properties.verdicts.items.properties.says) {   // the reading of a knockout answer has its own test (knockout-check.test.js): here it agrees
      const { saved, answers: given } = JSON.parse(request.messages[0].content);
      return reply({ verdicts: given.map(({ id }) => ({ id, line: saved.find((line) => line.length > 12), place: 'named', says: 'agrees' })) });
    }
    calls.check.push(request);
    if (states instanceof Error) throw states;
    const items = JSON.parse(request.messages[0].content);
    return reply({ verdicts: states === 'silent' ? [] : items.map((item) => ({ id: item.id, states })) });
  } } } };
}
const envOf = (over = {}) => ({ PROFILE_TEXT: '# Alex Doe\nWork permit: Swiss C permit', ANSWERS_TEXT: '', CV_FACTS_TEXT: 'employer: Acme | title: Engineer', store: { findJob: async () => null, kit: async () => null }, ...over });
const fill = async (kind, answer, { env = {}, states, label } = {}) => {
  const { calls, client } = model([answer], states);
  const done = await answerForm(envOf(env), { url: 'https://forms.example.test/a', fields: [fieldOf(kind, label)], page_text: '' }, client);
  return { calls, answers: done.answers };
};
const typed = (answers) => answers.filter((a) => a.use === 'fill' && a.value !== '');

for (const [kind, { value, saved }] of Object.entries(TYPES)) {
  test(`${kind}: nothing saved states it, whatever fact the AI names -> no answer, no suggestion, no second question`, async () => {
    for (const fact of ['other_saved', 'work_permit', 'employment_history', 'drafted_kit', 'none']) {
      const { answers, calls } = await fill(kind, said({ value, fact, source: 'Public official: never' }));
      assert.deepEqual(answers.map((a) => [a.value, a.use, a.declares]), [['', 'kind', 'held']], fact);
      assert.equal(calls.check.length, 0, 'a line that is not saved costs nothing more');
    }
  });

  test(`${kind}: a saved answer states it -> filled from it`, async () => {
    for (const fact of ['other_saved', 'none']) {
      const { answers, calls } = await fill(kind, said({ value, fact, source: saved }), { env: { ANSWERS_TEXT: `# Answers\n- ${saved}` } });
      assert.deepEqual(answers.map((a) => [a.value, a.use, a.declares]), [[value, 'fill', 'stated']], fact);
      assert.equal(calls.check.length, 1);
    }
  });

  test(`${kind}: the line is saved but says nothing about this question -> left`, async () => {
    const { answers } = await fill(kind, said({ value, fact: 'work_permit', source: 'Work permit: Swiss C permit' }), { states: 'no' });
    assert.deepEqual(typed(answers), []);
    assert.equal(answers[0].value, '');
  });
}

test('unsure, busy or silent on the saved line -> left for the person', async () => {
  for (const states of ['unsure', new Error('busy'), 'silent']) {
    const { answers } = await fill('menu', said({ source: TYPES.menu.saved }), { states, env: { ANSWERS_TEXT: TYPES.menu.saved } });
    assert.deepEqual(answers.map((a) => [a.value, a.use]), [['', 'kind']], String(states));
  }
});

test('the whole kind of question, whatever its category or wording: conflict, criminal record, sanctions, relatives, a binding agreement', async () => {
  for (const label of ['Do you have a conflict of interest?', 'Haben Sie Vorstrafen?', 'Are you subject to sanctions?', 'Is a relative of yours employed here?', 'Are you bound by an employment agreement?']) {
    for (const category of ['knockout', 'normal', 'legal', 'consent']) {
      const { answers } = await fill('radio', said({ category, fact: 'relatives_at_this_company' }), { label });
      assert.deepEqual(typed(answers), [], `${label} ${category}`);
    }
  }
});

test('experience choices need saved evidence for the scope they claim', async () => {
  assert.match(DECLARES_RULE, /supporting teams that use a technology, operating it, and having no hands-on experience are distinct/);
  assert.match(DECLARES_RULE, /No mention of direct operation does not establish no experience/);
  const label = 'Which best describes your experience with production AI infrastructure?';
  const choices = ['I operate production models', 'I support teams running models', 'No hands-on experience'];
  const saved = 'I maintained Terraform modules for teams running language models';
  for (const [value, states, expected] of [[choices[0], 'no', ''], [choices[1], 'yes', choices[1]], [choices[2], 'no', '']]) {
    const { client, calls } = model([said({ category: 'normal', value, source: saved })], states);
    const done = await answerForm(envOf({ ANSWERS_TEXT: saved }),
      { url: 'https://forms.example.test/a', fields: [{ ...fieldOf('radio', label), options: choices }] }, client);
    assert.equal(done.answers[0].value, expected, value);
    assert.equal(calls.check.length, 1);
    const prompt = calls.formRequests[0].system.map(part => part.text).join('\n');
    assert.match(prompt, /supporting teams that use a technology, operating it, and having no hands-on experience are distinct/);
    assert.match(prompt, /No mention of direct operation does not establish no experience/);
  }
});

test('the app\'s own words are no source: a line marked new, guess or two answers, the kit, an open question', async () => {
  const line = TYPES.menu.saved;
  for (const mark of ['(new)', '(guess)', '(two answers: Yes)']) {
    for (const text of [`${line} ${mark}`, `| Public official in the last 5 years | No ${mark} |`]) {
      const { answers, calls } = await fill('menu', said({ source: text.startsWith('|') ? 'Public official in the last 5 years' : line }), { env: { ANSWERS_TEXT: text } });
      assert.deepEqual([typed(answers), calls.check.length], [[], 0], text);
    }
  }
  const kit = { answers: [{ field: 'q', question: LABEL, answer: line }], cover_letter: '' };
  assert.deepEqual(typed((await fill('menu', said({ source: line, fact: 'drafted_kit' }), { env: { store: { findJob: async () => ({ id: 1 }), kit: async () => kit } } })).answers), []);
  assert.deepEqual(savedLines({ standard: `${line}\nCriminal record: ❓ to confirm` }), [line]);
});

test('a line quoted with or without its bullet, bold or table bars is the same line; part of a word, or "No" alone, is not', async () => {
  const ways = [`- ${TYPES.menu.saved}`, `**Public official in the last 5 years:** No`, TYPES.menu.saved, '| Public official in the last 5 years | No |'];
  for (const text of ways) for (const source of ways) assert.equal(typed((await fill('menu', said({ source }), { env: { ANSWERS_TEXT: text } })).answers).length, 1, `${text} <- ${source}`);
  for (const source of ['No', 'ublic official in the last']) assert.deepEqual(typed((await fill('menu', said({ source }), { env: { ANSWERS_TEXT: ways[0] } })).answers), [], source);
});

test('what the person answered for this job is a source', async () => {
  const env = { store: { findJob: async () => ({ id: 1 }), kit: async () => null, jobAnswers: async () => [{ question: LABEL, answer: 'No' }] } };
  assert.equal(typed((await fill('menu', said({ source: LABEL }), { env })).answers).length, 1);
});

test('worked here before keeps the owner\'s 18 Dec rule: "No" from the CV\'s history, with no second question; any other fact is checked', async () => {
  const kept = await fill('menu', said({ declares: 'worked_here', fact: 'employment_history' }));
  assert.deepEqual([typed(kept.answers).length, kept.calls.check.length], [1, 0]);
  assert.deepEqual(typed((await fill('menu', said({ declares: 'worked_here', fact: 'other_saved' }))).answers), []);
});

test('a question that declares nothing is untouched and costs no declaration check', async () => {
  const { answers, calls } = await fill('menu', said({ declares: 'none', fact: 'other_saved' }), { label: 'Are you willing to travel?' });
  assert.deepEqual([answers[0].value, answers[0].use, calls.check.length], ['No', 'fill', 0]);
});

// A form kept from before this check (desktop/lib/kept-forms.js): its answers carry `recheck` until they are judged once.
const restore = async (kept, answer, { ai = true, states = 'yes', env = {}, field = fieldOf('radio') } = {}) => {
  const { calls, client } = model(answer ? [answer] : [], states), checked = [];
  const response = await worker.fetch(new Request('https://bot.test/extension/answer', { method: 'POST', headers: { Authorization: 'Bearer s', 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://forms.example.test/a', fields: [field] }) }),
  envOf({ EXTENSION_TOKEN: 's', ...(ai ? { aiClient: client } : {}), nightAnswers: () => ({ answers: [{ field: 'q', use: 'fill', confidence: 'high', fact: 'none', ...kept }], rest: [] }),
    onKeptChecked: (url, list) => checked.push(...list), ...env }), {});
  return { calls, checked, answers: (await response.json()).answers };
};

test('reopening a kept form: a declaration nothing saved states becomes an open question, and stays one', async () => {
  const { answers, checked } = await restore({ value: 'No', recheck: 'k' }, said({ source: 'never saved' }));
  assert.deepEqual(typed(answers), []);
  assert.deepEqual(checked.map((c) => [c.key, c.answer.value]), [['k', '']]);
});

test('reopening: a saved declaration, and an ordinary choice, come back filled; the person\'s own answer is never asked', async () => {
  const stated = await restore({ value: 'No', recheck: 'k' }, said({ source: TYPES.radio.saved }), { env: { ANSWERS_TEXT: TYPES.radio.saved } });
  assert.equal(typed(stated.answers).length, 1);
  const ordinary = await restore({ value: 'Yes', recheck: 'k' }, said({ value: 'Yes', declares: 'none', fact: 'none', category: 'normal' }));
  assert.deepEqual(typed(ordinary.answers).map((a) => a.value), ['Yes']);
  const mine = await restore({ value: 'No', recheck: 'k', mine: true }, null);
  assert.deepEqual([typed(mine.answers).length, mine.calls.form], [1, 0]);
});

test('reopening: an older "No" to "have you worked here" is not typed back when the CV\'s history no longer says so (Claude review on #4991)', async () => {
  const asks = said({ value: '', declares: 'worked_here', fact: 'employment_history' });
  assert.deepEqual(typed((await restore({ value: 'No', recheck: 'k' }, asks)).answers), []);
  const still = await restore({ value: 'No', recheck: 'k' }, { ...asks, value: 'No' });
  assert.deepEqual(typed(still.answers).map((a) => a.value), ['No']);
});

test('reopening: a declaration in a text box or a tick that the AI reads as legal stays open, and is kept as open (Codex review on #4991)', async () => {
  for (const [kind, value] of [['text', 'No'], ['tick', 'checked']]) {
    const { answers, checked } = await restore({ value, recheck: 'k' }, said({ value, category: 'legal' }), { field: fieldOf(kind) });
    assert.deepEqual(answers.map((a) => [a.value, a.category, a.use, a.declares]), [['', 'legal', 'kind', 'held']], kind);
    assert.deepEqual(checked.map((c) => [c.answer.value, c.answer.declares]), [['', 'held']], kind);
  }
  const unmarked = await restore({ value: 'No', recheck: 'k' }, said({ value: '', category: 'legal', declares: 'none' }), { field: fieldOf('text') });
  assert.deepEqual(typed(unmarked.answers), []);
});

test('an answer that does not say whether it declares something is never ordinary: shown, not typed, on a new form and on a kept one (Codex review on #4991)', async () => {
  for (const kind of Object.keys(TYPES)) {
    for (const over of [{}, { category: 'normal' }, { category: 'normal', fact: 'none', confidence: 'medium', use: 'propose' }]) {   // a guess of an ordinary category is typed by the guess floor
      const { answers } = await fill(kind, said({ value: TYPES[kind].value, declares: undefined, ...over }));
      assert.deepEqual([typed(answers).length, answers[0].use], [0, 'propose'], `${kind} ${JSON.stringify(over)}`);
    }
  }
  const { answers } = await fill('text', said({ value: '3 months', declares: undefined, fact: 'notice_period' }), { label: 'Notice period', env: { ANSWERS_TEXT: 'Notice period: 3 months' } });
  assert.deepEqual(typed(answers).map((a) => a.value), ['3 months'], 'a plain box that asks nothing cannot declare');
  const kept = await restore({ value: 'No', recheck: 'k' }, said({ declares: undefined }));
  assert.deepEqual([typed(kept.answers).length, kept.answers[0].value, kept.answers[0].use, kept.checked], [0, 'No', 'propose', []]);
});

test('reopening with no AI, or a failed check: a choice never checked is only suggested', async () => {
  const none = await restore({ value: 'No', recheck: 'k' }, null, { ai: false });
  assert.deepEqual(none.answers.map((a) => [a.value, a.use]), [['No', 'propose']]);
});

test('a form Ready to send before this check (its answers were never judged) is checked the same way; a judged one costs nothing', async () => {
  const before = await restore({ value: 'No', category: 'knockout', fact: 'work_permit' }, said({ value: '' }));
  assert.deepEqual([typed(before.answers).length, before.calls.form], [0, 1]);
  const judged = await restore({ value: 'No', category: 'knockout', declares: 'stated' }, null);
  assert.deepEqual([typed(judged.answers).length, judged.calls.form], [1, 0]);
});

// Owner, 23 Dec 2026, asked via AskUserQuestion: "All, never ask": a legal statement is accepted by the Consent boxes setting; one that states a fact about the person only when a saved line states it.
const CERTIFY = 'I certify that I am not a public official.', SAVED = 'Public official in the last 5 years: No';
const accepts = (over) => said({ value: 'checked', category: 'consent', fact: 'none', ...over });
test('a statement to accept that states a fact: with its saved line it is a consent for the setting, without one it is the person\'s', async () => {
  const read = (done) => done.answers.map((a) => [a.category, a.use, a.consent, a.value]);
  const stated = await fill('tick', accepts({ source: SAVED }), { label: CERTIFY, env: { ANSWERS_TEXT: SAVED } });
  assert.deepEqual([read(stated), stated.calls.check.length], [[['legal', 'kind', true, 'checked']], 1]);
  assert.deepEqual(typed(stated.answers), [], 'never an ordinary typed answer: the setting decides');
  for (const [over, options] of [[{ source: '' }, {}], [{ source: SAVED }, {}], [{ source: SAVED }, { states: 'no', env: { ANSWERS_TEXT: SAVED } }], [{ source: SAVED }, { states: new Error('busy'), env: { ANSWERS_TEXT: SAVED } }],
    [{ declares: 'none', fact: 'work_permit' }, {}]]) {   // the last: the reading named a fact and forgot to call it a declaration
    assert.deepEqual(read(await fill('tick', accepts(over), { label: CERTIFY, ...options })), [['legal', 'kind', false, '']], JSON.stringify(over));
  }
});

test('a certification that states no fact, and an arbitration agreement, are consents with no second question', async () => {
  for (const label of ['I hereby certify that I have not knowingly withheld any information.', 'I agree to the Mutual Arbitration Agreement.']) {
    const { answers, calls } = await fill('tick', accepts({ declares: 'none' }), { label });
    assert.deepEqual([answers.map((a) => [a.category, a.consent, a.value]), calls.check.length], [[['legal', true, 'checked']], 0], label);
  }
});

test('a signature or a signing date is never typed, whatever the reading calls it', async () => {
  for (const category of ['legal', 'consent']) {
    const { answers } = await fill('text', accepts({ value: 'Alex Doe', declares: 'none', category }), { label: 'Signature' });
    assert.deepEqual([typed(answers), answers.some((a) => a.consent === true)], [[], false], category);
  }
});

// Why (31 Dec 2026): once our server was told the job's place, the home check could type more; where someone means to work from is not where they live, whatever the place says.
test('the home check is told that an intention is never stated by where they live, and its "no" leaves a suggestion', async () => {
  const answer = said({ value: 'From home', use: 'propose', fact: 'home_location', declares: 'none', source: 'Lives in Zurich, Switzerland.' });
  const { calls, client } = model([answer], 'no');
  const done = await answerForm(envOf({ PROFILE_TEXT: '# Alex Doe\nLives in Zurich, Switzerland.' }), { url: 'https://forms.example.test/a', fields: [{ field: 'q', label: 'From where do you intend to work?', type: 'select', options: ['From home', 'From an office'] }], page_text: '' }, client);
  assert.match(calls.check[0].system, /future or an intention[^.]*is not stated by where they live now/);
  assert.equal(done.answers[0].use, 'propose');
});

// Why (31 Dec 2026): a measured run left "country of residence" held and its log could not say which condition did it.
test("a held answer and a home answer say which condition left them, with the control's kind and how many options it showed, never the words", async () => {
  const ask = async (over, field) => {
    const { client } = model([said(over)], 'no');
    let seen;
    await answerForm({ ...envOf({ PROFILE_TEXT: '# Alex Doe\nLives in Zurich, Switzerland.' }), onAnswer: (counts) => { seen = counts.declared; } }, { url: 'https://forms.example.test/a', fields: [{ field: 'q', label: 'What is your current country of residence?', ...field }], page_text: '' }, client);
    return seen;
  };
  assert.deepEqual((await ask({ value: 'Switzerland', source: '' }, { type: 'combobox' })).holds, ['no_saved_line:combobox:0']);
  assert.deepEqual((await ask({ value: 'Switzerland', source: 'Lives in Zurich, Switzerland.' }, { type: 'select', options: ['Switzerland', 'France'] })).holds, ['not_stated:select:2']);
  assert.deepEqual((await ask({ value: 'Switzerland', fact: 'home_location', declares: 'none', source: 'Lives in Zurich, Switzerland.' }, { type: 'combobox' })).homes, ['not_a_choice:0']);
});
