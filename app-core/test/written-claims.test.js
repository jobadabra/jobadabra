// Guard: safety — a draft about the person's experience never says more than the lines they saved, neither when it is written nor when a restored form brings it back.
// Why (24 Dec 2026, seen live on 0.9.109, not sent): a draft claimed extensive, expert experience although the person's own line said "comfortable, not an expert", and a restored form gave it back 9 times unread.
// Made-up person and forms; a fake model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerForm } from '../src/extension.js';
import worker from '../src/index.js';

const LIMIT = 'Kafka: mainly one year at Northwind; comfortable, not an expert', NONE = 'I have not worked with satellite links', VAGUE = 'Satellite links: always keen to explore new fields (new)';
const STRONG = 'I have extensive experience with Kafka and I am highly proficient in running it at scale.', PLAIN = 'I ran Kafka for a year at Northwind. I am comfortable with it, not an expert.';
const field = { field: 'q', label: 'What is your experience running Kafka at scale over satellite links?', type: 'textarea', required: true };
const facts = { PROFILE_TEXT: `# Alex Doe\n- ${LIMIT}\n- ${NONE}`, ANSWERS_TEXT: `- ${VAGUE}`, CV_FACTS_TEXT: 'done at Northwind: ran Kafka clusters' };
const reply = (body) => ({ stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify(body) }] });
const draft = (value) => ({ field: 'q', value, note: '', confidence: 'medium', category: 'written', use: 'fill', fact: 'none', declares: 'none', source: '' });

/** `claims`: what the check says of the draft ([{claim, line, says}]), or an error; `honest`: its plainer version and the saved lines that rests on. */
function model(value, claims, missing = [], honest = '', honest_lines = []) {
  const checks = [], writes = [];
  return { checks, writes, messages: { create: async (request) => {
    if (!request.output_config.format.schema.properties.drafts) { writes.push(request); return reply({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: [draft(value)] }); }
    checks.push(request);
    if (claims instanceof Error) throw claims;
    return reply({ drafts: JSON.parse(request.messages[0].content).drafts.map(({ id }) => ({ id, claims, missing, honest, honest_lines })) });
  } } };
}
const fill = async (client) => (await answerForm({ ...facts, store: { findJob: async () => null, kit: async () => null } }, { url: 'https://forms.example.test/a', fields: [field] }, client)).answers.find((a) => a.field === 'q');

test('a claim stronger than the saved line is not typed: the question goes to the person, with what is missing', async () => {
  const client = model(STRONG, [{ claim: 'extensive experience with Kafka', line: LIMIT, says: 'stronger' }], ['Kafka over satellite links']);
  const answer = await fill(client);
  assert.equal(client.checks.length, 1, 'the draft is read a second time');
  assert.deepEqual([answer.value, answer.use, answer.remind], ['', 'kind', ['Kafka over satellite links']]);
});

test('a claim no saved line carries is not typed; a line nobody saved, or one the app wrote and nobody confirmed, carries nothing', async () => {
  for (const claim of [{ says: 'unsupported', line: '' }, { says: 'supported', line: 'Kafka: ten years, lead architect' }, { says: 'supported', line: VAGUE }]) {
    assert.equal((await fill(model(STRONG, [{ claim: 'highly proficient', ...claim }]))).value, '', JSON.stringify(claim));
  }
});

test('the plainer version is offered, so the person presses once; never when a line it rests on is not a saved one', async () => {
  const strong = [{ claim: 'extensive experience', line: LIMIT, says: 'stronger' }];
  const offered = await fill(model(STRONG, strong, [], PLAIN, [LIMIT]));
  assert.deepEqual([offered.value, offered.use, offered.draft], [PLAIN, 'propose', undefined]);
  for (const rests of [[], [LIMIT, 'Kafka: ten years'], [VAGUE]]) assert.deepEqual((({ value, use }) => [value, use])(await fill(model(STRONG, strong, [], PLAIN, rests))), ['', 'kind'], JSON.stringify(rests));
});

test('a liking or a motive needs no saved line', async () => {
  const why = 'I like building systems other teams rely on.';
  assert.deepEqual((({ value, use }) => [value, use])(await fill(model(why, [{ claim: 'likes building systems', line: '', says: 'not_a_fact' }]))), [why, 'fill']);
});

test('a draft that hides what the person saved they have not done is not typed as it is', async () => {
  const plainly = `${PLAIN} I have not worked with satellite links.`;
  const answer = await fill(model(PLAIN, [{ claim: 'ran Kafka', line: LIMIT, says: 'supported' }], [], plainly, [LIMIT, NONE]));
  assert.deepEqual([answer.value, answer.use], [plainly, 'propose']);
});

test('the log says what became of each draft: the field and code words, never a text', async () => {
  const traces = [], client = model(STRONG, [{ claim: 'extensive', line: LIMIT, says: 'stronger' }], [], PLAIN, [LIMIT]);
  await answerForm({ ...facts, onAnswer: (trace) => traces.push(trace), store: { findJob: async () => null, kit: async () => null } }, { url: 'https://forms.example.test/a', fields: [field] }, client);
  assert.deepEqual(traces[0].drafts, ['q:weakened:stronger']);
});

test('every claim rests on a saved line: the draft is typed as before', async () => {
  const answer = await fill(model(PLAIN, [{ claim: 'ran Kafka for a year', line: LIMIT, says: 'supported' }]));
  assert.deepEqual([answer.value, answer.use, answer.draft], [PLAIN, 'fill', 'draft']);
});

test('the check gets every saved line, never one the app wrote and nobody confirmed', async () => {
  const client = model(PLAIN, [{ claim: 'ran Kafka', line: LIMIT, says: 'supported' }]);
  await fill(client);
  const { saved } = JSON.parse(client.checks[0].messages[0].content);
  assert.ok(saved.includes(LIMIT) && saved.includes(NONE) && !saved.some((line) => line.includes('keen to explore')));
});

test('a busy AI: the draft is shown for review, never typed as an answer', async () => {
  assert.deepEqual((({ value, use }) => [value, use])(await fill(model(PLAIN, new Error('busy')))), [PLAIN, 'propose']);
});

const restore = async (kept, client) => {
  const stored = [];
  const env = { EXTENSION_TOKEN: 'ext-secret', aiClient: client, ...facts, store: { findJob: async () => null, kit: async () => null },
    nightAnswers: () => ({ answers: [{ field: 'q', value: STRONG, use: 'fill', confidence: 'high', category: 'normal', ...kept }], rest: [] }), onKeptChecked: (url, checked) => stored.push(...checked) };
  const response = await worker.fetch(new Request('https://bot.test/extension/answer', { method: 'POST', headers: { Authorization: 'Bearer ext-secret', 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://forms.example.test/a', fields: [field] }) }), env, {});
  return { answer: (await response.json()).answers.find((a) => a.field === 'q'), stored };
};

test('a restored draft from before the check is read once, and one that says too much is not given back', async () => {
  const client = model(STRONG, [{ claim: 'extensive experience', line: LIMIT, says: 'stronger' }]);
  const { answer, stored } = await restore({ draft: 'draft', recheck: 'k1' }, client);
  assert.deepEqual([client.checks.length, answer.value], [1, '']);
  assert.deepEqual([stored.length, stored[0].key], [1, 'k1'], 'the verdict is kept, so the next restore asks nothing');
});

test('a restored draft the AI could not read is offered, not typed, and read again next time', async () => {
  const { answer, stored } = await restore({ draft: 'draft', recheck: 'k1' }, model('', new Error('busy')));
  assert.deepEqual([answer.value, answer.use, stored.length], [STRONG, 'propose', 0]);
});

test('what the person wrote themselves is never read or changed', async () => {
  const client = model('', new Error('never asked'));
  assert.deepEqual([(await restore({ mine: true }, client)).answer.value, client.checks.length], [STRONG, 0]);
});
