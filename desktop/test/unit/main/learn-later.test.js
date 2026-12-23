// One check before every write of What we learned (owner, 23 Dec 2026: "an AI should triage so that we don't get confusing/duplicate/overlapping records"): what the AI wrote never touches an answer the
// person confirmed, what the person typed is never lost to a busy AI, and the drawer's Save joins the record it is about. The AI is a fake with fixed verdicts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {UNDECIDED, withoutContested} from '../../../lib/contested-answers.js';
import {fillFact} from '../../../lib/base-facts.js';
import {judgeWaiting, placeOne} from '../../../lib/learn-later.js';
import {save} from '../../../lib/learned.js';
import * as learnings from '../../../lib/learnings.js';
import * as sections from '../../../lib/profile-sections.js';
import * as questions from '../../../lib/questions.js';
import {localEnv} from '../../../lib/server-env.js';
import {createStorage} from '../../../lib/storage.js';
import * as store from '../../../lib/store/index.js';
import * as waiting from '../../../lib/waiting-answers.js';

const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-later-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
const page = s => store.openStore(s).page('answers');
const lines = async s => (await page(s).outline()).map(block => (block.type.startsWith('heading') ? `## ${block.text}` : block.text));
// verdictOf(answer, learnings) -> a verdict or null (the AI left it out). Only the learning call is answered; any other call gets an empty reply.
function fake(verdictOf) {
  const calls = [];
  return {calls, client: {messages: {create: async request => {
    const text = String(request.messages[0].content);
    if (!text.includes('<answers>\n')) return {content: [{type: 'text', text: '{}'}]};
    const part = name => JSON.parse(text.split(`<${name}>\n`)[1].split(`\n</${name}>`)[0]);
    const answers = part('answers'), kept = part('learnings');
    calls.push(answers.length);
    const verdicts = answers.map(each => [each, verdictOf(each, kept)]).filter(([, said]) => said).map(([each, said]) => ({label: each.label, topic: '', question: '', answer: '', key: '', ...said}));
    return {content: [{type: 'text', text: JSON.stringify({verdicts})}]};
  }}}};
}
const busy = {messages: {create: async () => { throw new Error('overloaded'); }}};
const TRAVEL = 'Willing to travel';

test('what the fill\'s AI wrote never touches a confirmed answer, whatever the verdict: it stays word for word and in use', async () => {
  for (const verdict of ['same', 'extends', 'conflicts']) for (const state of ['guess', 'new']) {
    const s = fresh();
    await page(s).write(`## Common questions\n- ${TRAVEL}: Yes, up to 20%\n`);
    const said = await learnings.learn(s, {client: fake(() => ({verdict, topic: TRAVEL, answer: 'Yes, up to 50%'})).client, answers: [{label: 'Travel?', value: 'Yes, up to 50%', state}]});
    assert.deepEqual(await lines(s), ['## Common questions', `${TRAVEL}: Yes, up to 20%`], `${state} ${verdict}`);
    assert.deepEqual(said.unplaced, verdict === 'same' ? [] : ['Travel?']);
  }
});

test('a surer source takes the place of a guess; a guess never takes the place of what was read in the person\'s data', async () => {
  const s = fresh();
  await page(s).write('## Learned from forms\n- Team size: Small (guess)\n- Pets: None (new)\n');
  await learnings.learn(s, {client: fake(each => ({verdict: 'conflicts', topic: each.label})).client, answers: [{label: 'Team size', value: 'Large', state: 'new'}, {label: 'Pets', value: 'A dog', state: 'guess'}]});
  assert.deepEqual(await lines(s), ['## Learned from forms', 'Team size: Large (new)', 'Pets: None (new)']);
});

test('a "new" topic the list already has is that record: the person\'s other answer is shown beside it, never dropped', async () => {
  const s = fresh();
  await page(s).write(`## Common questions\n- ${TRAVEL}: Yes\n`);
  await learnings.learn(s, {client: fake(() => ({verdict: 'new', question: TRAVEL, answer: 'No'})).client, answers: [{label: 'Reisen?', value: 'No', state: ''}]});
  assert.deepEqual(await lines(s), ['## Common questions', `${TRAVEL}: Yes (two answers: No)`]);
});

test('a busy AI: what was typed at Submit waits in its own words, nothing is written beside a record, and it is placed later by itself', async () => {
  const s = fresh();
  await page(s).write(`## Common questions\n- ${TRAVEL}: Yes\n`);
  const typed = {job: 'https://jobs.example.test/1', items: [{label: 'Reisebereitschaft', value: 'Ja'}, {label: 'Driving license', value: 'B'}]};
  assert.deepEqual(await save(s, typed, {client: busy}), {ok: true, count: 0}, 'nothing is said to be learned yet');
  assert.deepEqual(await lines(s), ['## Common questions', `${TRAVEL}: Yes`]);
  assert.deepEqual(waiting.list(s).map(each => [each.label, each.value]), [['Reisebereitschaft', 'Ja'], ['Driving license', 'B']]);
  const ai = fake(each => (each.label === 'Reisebereitschaft' ? {verdict: 'same', topic: TRAVEL} : {verdict: 'new', question: 'Driving license', answer: 'B'}));
  assert.equal(await judgeWaiting(s, {client: ai.client}), 2);
  assert.deepEqual(await lines(s), ['## Common questions', `${TRAVEL}: Yes`, `## ${learnings.HEADING}`, 'Driving license: B']);
  assert.deepEqual(waiting.list(s), []);
  assert.equal(await judgeWaiting(s, {client: ai.client}), 0);
  assert.equal(ai.calls.length, 1, 'nothing waits: no call');
});

test('an answer the AI keeps silent on is asked about a few times, then kept without another call; newer words start again', async () => {
  const s = fresh(), silent = fake(() => null);
  await save(s, {items: [{label: 'Pets', value: 'None'}]}, {client: silent.client});
  for (let round = 0; round < waiting.MAX_TRIES + 3; round++) await judgeWaiting(s, {client: silent.client});
  assert.equal(silent.calls.length, waiting.MAX_TRIES);
  assert.deepEqual(waiting.list(s).map(each => each.value), ['None'], 'still kept');
  waiting.keep(s, [{label: 'Pets', value: 'A dog'}]);
  assert.deepEqual(waiting.list(s).map(each => [each.value, each.tries]), [['A dog', 0]]);
});

test('a damaged file of waiting answers is set aside and the learning goes on', () => {
  const s = fresh();
  fs.writeFileSync(s.path('waiting-answers.json'), '{"answers": [');
  waiting.keep(s, [{label: 'Pets', value: 'None'}]);
  assert.deepEqual(waiting.list(s).map(each => each.value), ['None']);
  assert.ok(fs.existsSync(s.path('waiting-answers.json.damaged')));
});

test('a form with more answers than one call takes loses none, and the second call sees what the first one wrote', async () => {
  const s = fresh();
  const ai = fake((each, kept) => (kept.some(one => one.question === 'Topic 1') && each.label === 'Again 1' ? {verdict: 'same', topic: 'Topic 1'} : {verdict: 'new', question: each.label, answer: each.value}));
  const answers = [...Array.from({length: 45}, (_, at) => ({label: `Topic ${at + 1}`, value: 'x1', state: 'new'})), {label: 'Again 1', value: 'x1', state: 'new'}];
  const said = await learnings.learn(s, {client: ai.client, answers});
  assert.deepEqual(ai.calls, [40, 6]);
  assert.deepEqual([said.counts.added, said.counts.same, (await lines(s)).length], [45, 1, 46]);
});

test('two forms at the same time write one record of one topic', async () => {
  const s = fresh();
  const ai = fake((each, kept) => (kept.length ? {verdict: 'same', topic: TRAVEL} : {verdict: 'new', question: TRAVEL, answer: 'Yes'}));
  await Promise.all(['Travel?', 'Reisen?'].map(label => learnings.learn(s, {client: ai.client, answers: [{label, value: 'Yes', state: 'new'}]})));
  assert.deepEqual(await lines(s), [`## ${learnings.HEADING}`, `${TRAVEL}: Yes (new)`]);
});

test('a detail typed on a form fills that detail while it is empty, and never changes one the person gave', async () => {
  const s = fresh(), ai = fake(() => ({verdict: 'owned', topic: 'Notice period'}));
  const type = value => save(s, {items: [{label: 'Wie lange ist Ihre Kündigungsfrist?', value}]}, {client: ai.client});
  assert.equal((await type('3 months')).count, 1);
  const notice = async () => (await sections.read(s)).availability.filter(line => line.label === 'Notice period').map(line => line.value);
  assert.deepEqual(await notice(), ['3 months']);
  assert.equal((await type('1 month')).count, 0);
  assert.deepEqual(await notice(), ['3 months']);
  assert.deepEqual(await lines(s), []);
  assert.equal(await fillFact(s, 'United States', 'Yes'), false, 'a right to work is never written from a form');
});

test('the drawer\'s Save joins the record it is about, and its question counts as answered; what differs from a confirmed record keeps its own words', async () => {
  const s = fresh();
  await page(s).write(`## Common questions\n- ${TRAVEL}: Yes\n`);
  const same = fake(() => ({verdict: 'same', topic: TRAVEL})), other = fake(() => ({verdict: 'conflicts', topic: TRAVEL}));
  assert.deepEqual(await questions.remember(s, 'Are you happy to travel?', 'Yes', undefined, {place: placeOne, ai: {client: same.client}}), {ok: true, record: {question: TRAVEL, answer: 'Yes', fresh: false}}, 'the drawer names the record that holds it');
  assert.deepEqual(await lines(s), ['## Common questions', `${TRAVEL}: Yes`]);
  assert.ok((await questions.answeredKeys(s)).has('are you happy to travel'));
  await questions.remember(s, 'Can you travel every week?', 'No', undefined, {place: placeOne, ai: {client: other.client}});
  await questions.remember(s, 'Do you own a car?', 'No', undefined, {place: placeOne, ai: {client: busy}});
  assert.deepEqual((await lines(s)).slice(1), [`${TRAVEL}: Yes`, 'Can you travel every week?: No', 'Do you own a car?: No']);
  assert.deepEqual(waiting.list(s).map(each => [each.label, each.written]), [['Do you own a car?', true]], 'saved at once; only its check waits');
});

test('an answer the drawer saved while the AI was busy is checked later: a repeat leaves for the record it repeats, new knowledge becomes a record in general words, anything else stays word for word', async () => {
  const s = fresh();
  await page(s).write(`## Common questions\n- ${TRAVEL}: Yes\n`);
  const asked = {'Are you happy to travel?': 'Yes', 'Can you travel every week?': 'No', 'Do you own a car?': 'No', 'Do you have a pet?': 'No'};
  for (const [question, value] of Object.entries(asked)) await questions.remember(s, question, value, undefined, {place: placeOne, ai: {client: busy}});
  assert.equal((await lines(s)).length, 6, 'all usable at once');
  await questions.remember(s, 'Do you have a pet?', 'Yes, a dog', undefined, {place: placeOne, ai: {client: busy}});   // changed since
  const said = {'Are you happy to travel?': {verdict: 'same', topic: TRAVEL}, 'Can you travel every week?': {verdict: 'conflicts', topic: TRAVEL}, 'Do you own a car?': {verdict: 'new', question: 'Car', answer: 'None'}};
  const ai = fake(each => said[each.label] || {verdict: 'same', topic: TRAVEL});
  await judgeWaiting(s, {client: ai.client});
  assert.deepEqual((await lines(s)).slice(1), [`${TRAVEL}: Yes`, 'Can you travel every week?: No', 'Do you have a pet?: Yes, a dog', `## ${learnings.HEADING}`, 'Car: None']);
  assert.ok((await questions.answeredKeys(s)).has('are you happy to travel'), 'still answered, by the record');
  assert.deepEqual(waiting.list(s), []);
});

test('a fill reads a line with two answers as open, with neither of them; every other line as it is, and the page keeps both', async () => {
  const s = fresh(), text = `## Common questions\n- ${TRAVEL}: Yes (two answers: No) [yes/no]\n- **Pets?** None (two answers: A dog)\n- Notice period: 3 months\n| Question | Answer |\n| Contract type | Permanent (two answers: Freelance) |\n| Team size | Small (guess) |`;
  assert.deepEqual(withoutContested(text).split('\n'), ['## Common questions', `- ${TRAVEL}: ${UNDECIDED}`, `- **Pets?** ${UNDECIDED}`, '- Notice period: 3 months', '| Question | Answer |', `| Contract type | ${UNDECIDED} |`, '| Team size | Small (guess) |']);
  await page(s).write(text);
  const read = await localEnv(s).ANSWERS_TEXT;
  assert.ok(read.includes(UNDECIDED) && !/Freelance|A dog/.test(read), read);
  assert.match(await page(s).text(), /Permanent \(two answers: Freelance\)/);
});

test('an answer whose line keeps changing under the write is asked about a few times, never every half hour for ever', async () => {
  const s = fresh();
  await page(s).write(`## Common questions\n- ${TRAVEL}: Yes\n`);
  let round = 0;
  // The line is edited while the AI answers, each time: the check's own write then finds other words and is not made.
  const ai = fake(() => ({verdict: 'extends', topic: TRAVEL, answer: 'Yes, up to 50%'})), create = ai.client.messages.create;
  ai.client.messages.create = async request => { const said = await create(request); await page(s).write(`## Common questions\n- ${TRAVEL}: No, version ${++round}\n`); return said; };
  await save(s, {items: [{label: 'Travel share', value: 'Up to 50%'}]}, {client: ai.client});
  assert.deepEqual(waiting.list(s).map(each => each.value), ['Up to 50%'], 'not written, so it waits (positive control)');
  for (let at = 0; at < waiting.MAX_TRIES + 3; at++) await judgeWaiting(s, {client: ai.client});
  assert.equal(ai.calls.length, waiting.MAX_TRIES);
  assert.deepEqual(waiting.list(s).map(each => each.value), ['Up to 50%'], 'the words are still kept');
});

test('a detail that could not be written waits with its words: the Save succeeds, and the next check writes it', async () => {
  const s = fresh(), ai = fake(() => ({verdict: 'owned', topic: 'Notice period'}));
  const typed = {job: 'https://jobs.example.test/1', items: [{label: 'Kündigungsfrist', value: '2 months'}]};
  const said = await save(s, typed, {client: ai.client, fill: async () => { throw new Error('the store is away'); }});
  assert.deepEqual(said, {ok: true, count: 0});
  assert.deepEqual(waiting.list(s).map(each => [each.label, each.value, each.url, each.tries]), [['Kündigungsfrist', '2 months', typed.job, 1]]);
  await judgeWaiting(s, {client: ai.client});
  assert.equal((await sections.read(s)).availability.find(line => line.label === 'Notice period').value, '2 months');
  assert.deepEqual(waiting.list(s), []);
});

test('a detail that never gets written is not asked about for ever', async () => {
  const s = fresh(), ai = fake(() => ({verdict: 'owned', topic: 'Notice period'})), fill = async () => { throw new Error('the store is away'); };
  await save(s, {items: [{label: 'Kündigungsfrist', value: '2 months'}]}, {client: ai.client, fill});
  for (let at = 0; at < waiting.MAX_TRIES + 3; at++) await judgeWaiting(s, {client: ai.client, fill});
  assert.equal(ai.calls.length, waiting.MAX_TRIES);
  assert.deepEqual(waiting.list(s).map(each => each.value), ['2 months']);
});

test('the waiting list itself cannot be written: the answer goes on the page under the form\'s own words, and the Save succeeds', async () => {
  const s = fresh();
  fs.mkdirSync(s.path('waiting-answers.json'));   // a folder where the file belongs: every read and write of the list fails
  assert.deepEqual(await save(s, {items: [{label: 'Driving license', value: 'B'}]}, {client: fake(() => null).client}), {ok: true, count: 1});
  assert.ok((await lines(s)).includes('Driving license: B'));
});
