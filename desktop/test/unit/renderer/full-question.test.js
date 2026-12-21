// A long question is keyed by its first 120 characters; the whole wording is shown and sent back where it is one question's alone (A114).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../../../lib/review.js';
import {pack} from '../../../lib/apply-readiness.js';
import {ensure} from '../../../lib/question-verdicts.js';
import {matchAnswers} from '../../../lib/ready-handoff.js';
import {readFromLook} from '../../../lib/triage-read.js';
import {askedItems} from '../../../renderer/asked-items.js';
import {fullWordings, shownQuestion, wholeOf} from '../../../renderer/full-question.js';

const LEAD = 'Please describe, with a concrete example from your own work, how you have designed a crawler that stays polite to the sites it';
const ONE = `${LEAD} reads while keeping its index fresh?`, TWO = `${LEAD} reads and what you would change today?`, KEY = ONE.slice(0, 120);
const reported = (id, labels) => {
  const sessions = [{id, url: 'https://jobs.example.test/a', title: 't', company: 'c', live: true}];
  review.report(sessions, {session: id, url: 'https://jobs.example.test/a', total: labels.length, left: labels.length, pending: labels});
  return review.allStates().find(state => state.id === id);
};

test('the report keeps the 120 key and carries the whole wording beside it', () => {
  const state = reported('long-1', [ONE, 'Phone']);
  assert.deepEqual(state.pending, [KEY, 'Phone']);
  assert.deepEqual(state.full, {[KEY]: ONE});
  assert.equal(review.fullLabel('long-1', KEY), ONE);
  assert.equal(review.fullLabel('long-1', 'Phone'), 'Phone');
  assert.equal(askedItems(state)[0].label, KEY);
  assert.equal(askedItems(state)[0].shown, ONE);
  assert.equal('full' in reported('short-1', ['Phone']), false);
});

test('two questions with the same first 120 characters have no one full wording: the key goes back as it is', () => {
  assert.equal(TWO.slice(0, 120), KEY);
  const state = reported('twins', [ONE, TWO]);
  assert.deepEqual(state.full, {[KEY]: ''});
  assert.equal(review.fullLabel('twins', KEY), '');
  assert.deepEqual(fullWordings({pending: [ONE], asks: [{label: TWO}]}), {[KEY]: ''});
  assert.ok(shownQuestion(state.full, KEY).endsWith('…'));
});

test('a report saved before this change shows a cut question ending at a word with "…", never as if complete', () => {
  const shown = shownQuestion(undefined, KEY);
  assert.ok(shown.endsWith('…') && ONE.startsWith(shown.slice(0, -1)) && ONE[shown.length - 1] === ' ', shown);
  assert.equal(shownQuestion(undefined, 'Phone'), 'Phone');
  assert.equal(review.fullLabel('never-reported', KEY), KEY);
  assert.equal(wholeOf({[`* ${KEY}`.slice(0, 120)]: `* ${ONE}`}, KEY), KEY, 'a key that is not this question is left alone');
});

test('a question replaced by another with the same first 120 characters: a press made for the first writes nothing', async () => {
  reported('replaced', [ONE]);
  reported('replaced', [TWO]);
  assert.equal(review.fullLabel('replaced', KEY), '');
  review.queueFill('replaced', KEY, 'for the first');
  assert.equal(await review.waitForFill('replaced', KEY, 'for the first'), 'refused');
});

test('a question of exactly 120 characters is whole, and shares its key with a longer one that begins with it', () => {
  assert.equal(shownQuestion(reported('exact', [KEY]).full, KEY), KEY);
  assert.deepEqual(fullWordings({pending: [KEY], filled: [ONE]}), {[KEY]: ''});
});

test('a kept answer, cut at 300, still matches the same long question read at 500', () => {
  const long = `${ONE} ${'Say what you measured. '.repeat(12)}`;
  const found = matchAnswers([{field: 'q1', label: long.slice(0, 300), answer: {value: 'kept'}}], [{field: 'q1', label: long.slice(0, 500)}]);
  assert.deepEqual([found.answers.length, found.rest.length], [1, 0]);
  const two = matchAnswers([{field: 'old', label: long.slice(0, 300), answer: {value: 'kept'}}], [{field: 'n1', label: `${long} first?`}, {field: 'n2', label: `${long} second?`}]);
  assert.deepEqual([two.answers.length, two.rest.length], [0, 2], 'one kept answer is never put into two questions that begin alike');
});

test('the form check keeps 120-character keys and hands the whole question only to the AI', async () => {
  const read = readFromLook({simple: true, why: '', questions: [ONE, 'Phone']});
  assert.deepEqual(read.questions, [KEY, 'Phone']);
  assert.deepEqual(read.full, {[KEY]: ONE});
  assert.equal(pack({...read, match: {missing: [], unjudged: 0}}).includes(ONE), false);
  const asked = [], client = {messages: {create: async body => { asked.push(body.messages[0].content); return {content: [{type: 'text', text: JSON.stringify({verdicts: [{label: ONE, verdict: 'reusable'}]})}]}; }}};
  const storage = {kept: {}, settings() { return this.kept; }, saveSettings(patch) { Object.assign(this.kept, patch); }};
  const {verdicts} = await ensure(storage, [KEY], {ai: {client}, full: read.full});
  assert.ok(asked[0].includes(ONE));
  assert.deepEqual(Object.values(verdicts).map(entry => entry.question), [KEY]);
});
