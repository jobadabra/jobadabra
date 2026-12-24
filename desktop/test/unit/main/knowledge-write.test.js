// How a filled form becomes knowledge (owner, 23 Dec 2026): typed words are "mot-a-mot.. We should interpret that and make in the form of a knowledge"; clear evidence from the CV or the profile is not saved
// again; a guess goes "to the user for confirmation/completion/approval before staying stable". One shared step for Submit, the drawer and the later check. Fictional answers, a fake AI with fixed verdicts.
import {wordingReply} from '../../fake-wording.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {keepAnswer} from '../../../lib/answer-keeping.js';
import * as review from '../../../lib/details-review.js';
import {judgeWaiting, placeOne} from '../../../lib/learn-later.js';
import * as words from '../../../lib/learned-words.js';
import {save} from '../../../lib/learned.js';
import * as learnings from '../../../lib/learnings.js';
import {openShown} from '../../../lib/question-lists.js';
import * as questions from '../../../lib/questions.js';
import {createStorage} from '../../../lib/storage.js';
import * as store from '../../../lib/store/index.js';
import {keyOf} from '../../../renderer/question-filter.js';

const JOB = 'https://jobs.example.test/1', H = `## ${learnings.HEADING}`;
const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-know-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
const page = s => store.openStore(s).page('answers');
const lines = async s => (await page(s).outline()).map(block => (block.type.startsWith('heading') ? `## ${block.text}` : block.text));
const fake = verdicts => ({messages: {create: async request => {
  const text = String(request.messages[0].content);
  if (wordingReply(request)) return wordingReply(request);
  if (!text.includes('<answers>\n')) return {content: [{type: 'text', text: '{}'}]};
  const asked = JSON.parse(text.split('<answers>\n')[1].split('\n</answers>')[0]);
  return {content: [{type: 'text', text: JSON.stringify({verdicts: asked.filter(each => verdicts[each.label]).map(each => ({label: each.label, topic: '', question: '', answer: '', adds: '', key: '', ...verdicts[each.label]}))})}]};
}}});
const submit = (s, items, verdicts) => save(s, {job: JOB, items: Object.entries(items).map(([label, value]) => ({label, value}))}, {client: fake(verdicts)});

test('typed at Submit and clear: a record in general words, with the person\'s own words kept behind it', async () => {
  const s = fresh();
  await submit(s, {'Have you worked in a SaaS or product company before?': 'Yes, 3 years at a payments startup'},
    {'Have you worked in a SaaS or product company before?': {verdict: 'new', question: 'Experience in SaaS or product companies', answer: '3 years at a payments startup'}});
  assert.deepEqual(await lines(s), [H, 'Experience in SaaS or product companies: 3 years at a payments startup']);
  assert.deepEqual(words.wordsOf(s, 'Experience in SaaS or product companies').map(({label, words: said, url}) => [label, said, url]),
    [['Have you worked in a SaaS or product company before?', 'Yes, 3 years at a payments startup', JOB]]);
});

test('typed at Submit and not clear: ONE general question, with the suggestion when their words hold one, never a record', async () => {
  const s = fresh();
  await submit(s, {'Shift work?': 'nights ok', 'Would you manage people?': 'maybe later'}, {'Shift work?': {verdict: 'unsure', question: 'Which shifts can you work', answer: 'Nights'},
    'Would you manage people?': {verdict: 'unsure', question: 'Would you like to lead a team', answer: ''}});
  assert.deepEqual(await lines(s), [H, 'Which shifts can you work: Nights (guess)', 'Would you like to lead a team: ❓']);
  assert.deepEqual((await questions.list(s)).map(each => each.question), ['Would you like to lead a team']);
  assert.equal(words.wordsOf(s, 'Would you like to lead a team')[0].words, 'maybe later');
  await submit(s, {'Lead others?': 'not now'}, {'Lead others?': {verdict: 'unsure', question: 'Would you like to lead a team', answer: ''}});
  assert.equal((await lines(s)).length, 3, 'asked once, however many forms');
  await submit(s, {'Are you comfortable with this?': 'ok'}, {'Are you comfortable with this?': {verdict: 'unsure', question: 'one_job', answer: ''}});
  assert.equal((await lines(s)).length, 3, 'no question that stands on its own: this job only');
});

test('a wording that says more than the person did is never saved: asked, or their own words beside the record', async () => {
  const s = fresh();
  await page(s).write('## Common questions\n- Willing to travel: Yes, up to 20%\n');
  await submit(s, {'Our Zurich office?': 'Zurich yes', 'Travel?': 'a bit more is fine'}, {'Our Zurich office?': {verdict: 'new', question: 'Where can you work', answer: 'Anywhere in Switzerland', adds: 'the whole country'},
    'Travel?': {verdict: 'extends', topic: 'Willing to travel', answer: 'Yes, up to 50%', adds: '50%'}});
  assert.deepEqual(await lines(s), ['## Common questions', 'Willing to travel: Yes, up to 20% (two answers: a bit more is fine)', H, 'Where can you work: ❓']);
});

test('a guess of the fill becomes a question, three a form at most, and says nothing about a topic the person has', async () => {
  const s = fresh();
  await page(s).write('## Common questions\n- Willing to travel: Yes\n');
  const topics = ['Pets', 'Hobbies', 'Team size', 'Sports', 'Willing to travel'];
  const learnt = await learnings.learn(s, {answers: topics.map(label => ({label, value: 'Some', state: 'guess'})), client: fake(Object.fromEntries(topics.map(label => [label, {verdict: 'new', question: label, answer: 'Some'}])))});
  assert.deepEqual(await lines(s), ['## Common questions', 'Willing to travel: Yes', H, 'Pets: Some (guess)', 'Hobbies: Some (guess)', 'Team size: Some (guess)']);
  assert.equal(learnt.counts.added, 0);
  assert.equal(learnt.counts.asked, 3);
  assert.deepEqual(learnt.guessed.map(each => each.topic), ['Pets', 'Hobbies', 'Team size'], 'the form of each guess is known');
  assert.ok(!learnt.evidence.some(each => each.topic === 'Pets'), 'a guess answers nothing');
  assert.deepEqual(words.list(s), [], 'an AI\'s answer is never kept as the person\'s words');
});

test('What we learned asks about a guess with its suggestion; few at a time; Confirm makes it a record', async () => {
  const s = fresh(), ai = {client: fake({})};
  await page(s).write(`${H}\n${Array.from({length: 8}, (_, at) => `- Topic number ${at}: Some (guess)`).join('\n')}\n`);
  const items = (await review.pending(s, {ai})).filter(each => each.details.guess);
  assert.equal(items.length, 8);
  assert.equal(items[0].proposal, 'Some');
  assert.equal((await openShown(s, {ai, rows: [], details: items})).learned.filter(each => each.details?.guess).length, 5);
  assert.equal((await review.answer(s, items[0].key, 'Some')).ok, true);
  assert.equal((await lines(s))[1], 'Topic number 0: Some');
});

test('the drawer goes through the same step: general words when clear, else a question or nothing, and the application keeps the exact words', async () => {
  const said = {'Main development language?': {verdict: 'new', question: 'Main programming language', answer: 'Go'}, 'Shift work?': {verdict: 'unsure', question: 'Which shifts can you work', answer: ''},
    'Our team?': {verdict: 'one_job'}, 'Travel?': {verdict: 'conflicts', topic: 'Willing to travel'}};
  const s = fresh(), mine = [];
  await page(s).write('## Common questions\n- Willing to travel: Yes\n');
  s.saveSettings({questionVerdicts: Object.fromEntries(Object.keys(said).map(label => [keyOf(label), {reuse: 'reusable', sensitive: false, person_only: false}]))});
  const keep = (label, value) => keepAnswer(s, label, value, 'session-1', {remember: questions.remember, forms: {answerMine: (_, asked, answer) => { mine.push([asked, answer]); return true; }}, log: () => {}, options: {ai: {client: fake(said)}, place: placeOne}});
  assert.deepEqual(await keep('Main development language?', 'Go'), {ok: true, saved: true, record: {question: 'Main programming language', answer: 'Go'}});
  for (const [label, value] of [['Shift work?', 'depends'], ['Our team?', 'Platform'], ['Travel?', 'No']]) assert.deepEqual(await keep(label, value), {ok: true, saved: false, here: true}, label);
  assert.deepEqual(await lines(s), ['## Common questions', 'Willing to travel: Yes (two answers: No)', H, 'Main programming language: Go', 'Which shifts can you work: ❓']);
  assert.deepEqual(mine, [['Shift work?', 'depends'], ['Our team?', 'Platform'], ['Travel?', 'No']]);
  assert.equal(words.wordsOf(s, 'Which shifts can you work')[0].words, 'depends');
});

test('saved while the AI was away: kept word for word at once, then a record in general words', async () => {
  const s = fresh(), away = {messages: {create: async () => { throw new Error('overloaded'); }}}, label = 'What is your main development language?';
  await questions.remember(s, label, 'mostly Go', undefined, {place: placeOne, ai: {client: away}});
  assert.deepEqual(await lines(s), [`${label}: mostly Go`]);
  await judgeWaiting(s, {client: fake({[label]: {verdict: 'new', question: 'Main programming language', answer: 'Mostly Go'}})});
  assert.deepEqual(await lines(s), [H, 'Main programming language: Mostly Go']);
  assert.equal(words.wordsOf(s, 'Main programming language')[0].words, 'mostly Go');
  assert.ok((await questions.answeredKeys(s)).has(keyOf(label)), 'the form\'s own question still counts as answered');
});

test('Change on the drawer\'s line rewrites that very record, and nothing beside it', async () => {
  const {answer} = await import('../../../lib/details-review.js');
  const s = fresh(), label = 'Main development language?';
  await page(s).write('## Common questions\n- Willing to travel: Yes\n');
  s.saveSettings({questionVerdicts: {[keyOf(label)]: {reuse: 'reusable', sensitive: false, person_only: false}}});
  const ai = {client: fake({[label]: {verdict: 'new', question: 'Main programming language', answer: 'Mostly Go'}})};
  const {record} = await keepAnswer(s, label, 'mostly Go', 'session-1', {remember: questions.remember, forms: {answerMine: () => true}, log: () => {}, options: {ai, place: placeOne}});
  const key = `details:taught:${JSON.stringify({page: 'answers', label: record.question, value: record.answer})}`;   // renderer/pages/saved-line.js keyOf
  assert.equal((await answer(s, key, 'Go and Python')).ok, true);
  assert.deepEqual(await lines(s), ['## Common questions', 'Willing to travel: Yes', H, 'Main programming language: Go and Python']);
  assert.equal((await answer(s, key, 'Rust')).ok, false, 'a record that changed since is never overwritten');
});
