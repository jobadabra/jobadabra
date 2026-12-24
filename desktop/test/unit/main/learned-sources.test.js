// What stands behind each record of What we learned (lib/learned-sources-handlers.js): the person's own words with their form, and the saved lines the forms' answers quoted. A deleted record takes its words along.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answerChainsFor} from '../../../lib/answer-chain.js';
import {learnedSources, registerLearnedSources} from '../../../lib/learned-sources-handlers.js';
import * as words from '../../../lib/learned-words.js';
import {noteGuessed, noteLearned} from '../../../lib/question-verdicts.js';
import {createStorage} from '../../../lib/storage.js';
import * as store from '../../../lib/store/index.js';
import {registerTextOutlineHandlers} from '../../../lib/text-outline-handlers.js';

const FORM = 'https://jobs.example.test/1', LINE = 'Team you like: Small teams';
const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-behind-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
const field = (question, won, outcome = 'filled') => ({question, field: question, type: 'text', looked: [], won, outcome, wrote: 'x', kept: 'x'});

test('the words name their company and day; only lines our own fill quoted are counted', () => {
  const s = fresh();
  noteLearned(s, [{label: 'Which team?', topic: 'Team you like'}], {url: FORM, company: 'Acme'});
  words.keep(s, [{topic: 'Team you like', label: 'Which team?', words: 'small ones'}], {url: FORM, now: 1000});
  answerChainsFor(s).note(FORM, [field('Which team?', {place: 'the AI', quote: LINE}), field('Again?', {place: 'the AI', quote: LINE}), field('Mine', {place: 'you', quote: 'typed by the person'}), field('Left', {place: 'the AI', quote: 'only offered'}, 'left'), field('None', {place: 'your CV'})]);
  const got = learnedSources(s);
  assert.deepEqual(got.words, {'team you like': [{label: 'Which team?', words: 'small ones', company: 'Acme', at: 1000}]});
  assert.deepEqual(got.quotes, [[LINE]]);
  assert.deepEqual(learnedSources(fresh()), {words: {}, quotes: []});
});

test('a guess names its form too, and its question still counts as open', () => {
  const s = fresh(), handlers = {};
  noteGuessed(s, [{label: 'Night work?', topic: 'Shift work?'}]);
  noteLearned(s, [{label: 'Which team?', topic: 'Team you like'}], {url: FORM});
  registerLearnedSources({ipcMain: {handle: (name, run) => { handlers[name] = run; }}, storage: s, DEMO: false});
  assert.deepEqual(handlers.learnedLabels(), {'night work': 'Shift work?', 'which team': 'Team you like'});
  assert.equal(s.settings().questionVerdicts['night work'].learned, undefined);
});

test('deleting a record on the page removes the words behind it, and only those', async () => {
  const s = fresh(), handlers = {};
  await store.openStore(s).page('answers').write(`# Answers\n\n- ${LINE}\n- Shift work?: No\n`);
  words.keep(s, [{topic: 'Team you like', label: 'a', words: 'small ones'}, {topic: 'Shift work?', label: 'b', words: 'never'}], {url: FORM});
  registerTextOutlineHandlers({ipcMain: {handle: (name, run) => { handlers[name] = run; }}, storage: s, DEMO: false, log: () => {}});
  const {items} = await handlers.textOutline(null, 'answers'), item = items.find(each => each.text === LINE);
  assert.equal((await handlers.textEdit(null, 'answers', [{op: 'remove', id: item.id, was: item.text}])).ok, true);
  assert.deepEqual(words.list(s).map(each => each.words), ['never']);
});
