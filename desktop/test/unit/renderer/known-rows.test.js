// Profile → About you, the pure part (renderer/known-rows.js): topics, what each view shows, the order, the counts, which questions are asked on the card, and the percent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {askable, countsOf, ordered, percents, topicOfHeading, visible} from '../../../renderer/known-rows.js';

const ROWS = [{label: 'Notice period', value: '1 month', state: 'confirmed'}, {label: 'Street', value: '', state: 'empty'}, {label: 'Team size', value: '5', state: 'check'}, {label: 'Industries', value: 'Developer tools', state: 'guess'}];
const names = rows => rows.map(row => row.label);

test('a view shows its state only; an empty line shows under All only; the search reads the name and the value', () => {
  assert.deepEqual(names(visible(ROWS)), names(ROWS));
  assert.deepEqual(names(visible(ROWS, {view: 'check'})), ['Team size']);
  assert.deepEqual(names(visible(ROWS, {view: 'confirmed'})), ['Notice period']);
  assert.deepEqual(names(visible(ROWS, {query: ' DEVELOPER '})), ['Industries']);
  assert.deepEqual(names(visible(ROWS, {view: 'confirmed', query: 'team'})), []);
});

test('what waits comes first, empty lines last; the counts leave empty lines out', () => {
  assert.deepEqual(names(ordered(ROWS)), ['Team size', 'Notice period', 'Industries', 'Street']);
  assert.deepEqual(countsOf(ROWS), {all: 3, check: 1, guess: 1, confirmed: 1});
  assert.equal(countsOf([...ROWS, {label: 'A question', value: '', state: 'check'}]).all, 4, 'a question with no answer yet is one line of To check, so one of All');
});

test('a heading of the answers page is a fixed topic when it says the same, else one of Other answers', () => {
  assert.equal(topicOfHeading('Eligibility'), 'work');
  for (const title of ['Common questions', 'Form-filling time', 'Learned from forms', 'My own heading']) assert.equal(topicOfHeading(title), 'other', title);
});

test('the card asks only what has nothing saved or suggested: never a choice between two answers, nor one to check', () => {
  const q = (key, more = {}) => ({key, ...more});
  assert.deepEqual(askable({learned: [q('open'), q('taught', {proposal: 'Yes'}), q('two', {details: {kind: 'conflict'}})], details: [q('gap', {details: {kind: 'missing'}}), q('stale', {details: {kind: 'check'}, value: 'x'})]}).map(each => each.key), ['open', 'gap']);
  assert.deepEqual(askable({}), []);
});

test('the percent is what the person told us: guesses apart, never 100 while something was not known, no forms no number', () => {
  assert.equal(percents({known: 86, guessed: 6, left: 8}).answered, 86);
  assert.equal(percents({known: 999, guessed: 0, left: 1}).answered, 99);
  assert.equal(percents({known: 1, guessed: 0, left: 999}).answered, 1);
  assert.equal(percents({known: 5}).answered, 100);
  assert.equal(percents({}), null);
});
