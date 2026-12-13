// The one Profile fact forms asked for most (lib/asked-facts.js; owner, 13 Dec 2026): counted from real forms, never a checklist, never a form's own question.
// Guard: data — a saved fact is never asked again, and an unread Profile asks nothing.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {askedFacts, stillMissing} from '../../../lib/asked-facts.js';

const job = (n, labels, extra = {}) => ({url: `https://jobs.example/${n}`, status: 'unreviewed', check: {match: {missing: labels.map(label => ({kind: 'detail', label, asked: label}))}}, ...extra});
const names = (jobs, more) => askedFacts({jobs, ...more}).map(fact => [fact.id, fact.count]);

test('counts the open jobs whose form lacked a fact, most asked first', () => {
  const jobs = [job(1, ['Notice period', 'Nationality']), job(2, ['notice period']), job(3, ['Notice period', 'Nationality'])];
  assert.deepEqual(names(jobs), [['notice', 3], ['nationality', 2]]);
  assert.equal(askedFacts({jobs})[0].url, 'https://jobs.example/1');
});

test('one form is not enough; applied, dismissed and old jobs do not count', () => {
  assert.deepEqual(names([job(1, ['Notice period'])]), []);
  assert.deepEqual(names([job(1, ['Notice period']), job(2, ['Notice period'], {status: 'applied'}), job(3, ['Notice period'], {status: 'dismissed'}), job(4, ['Notice period'], {stale: true})]), []);
});

test('a form\'s own question is never named as a Profile fact', () => {
  const own = {kind: 'answer', label: 'Notice period', asked: 'Notice period'};
  assert.deepEqual(names([job(1, ['Do you like dogs?']), job(2, ['Do you like dogs?'])]), []);
  assert.deepEqual(names([1, 2].map(n => ({...job(n, []), check: {match: {missing: [own]}}}))), []);
  assert.deepEqual(names([{url: 'x', status: 'unreviewed'}, {url: 'y', status: 'saved', check: {}}]), [], 'jobs never checked');
});

test('what fills met counts too: the larger number, never the sum', () => {
  const verdicts = {a: {reuse: 'details', fact: 'Notice period', asked: 5}, b: {reuse: 'reusable', fact: '', asked: 9}};
  assert.deepEqual(names([job(1, ['Notice period']), job(2, ['Notice period'])], {verdicts}), [['notice', 5]]);
  assert.equal(askedFacts({verdicts})[0].url, '', 'no open job lacks it: nothing to queue from');
});

test('"Don\'t keep" is respected, a saved fact is skipped, an unread Profile asks nothing', () => {
  const jobs = [job(1, ['Notice period', 'Nationality']), job(2, ['Notice period', 'Nationality'])], asked = askedFacts({jobs});
  assert.deepEqual(names(jobs, {never: ['notice']}), [['nationality', 2]]);
  assert.equal(stillMissing(asked, [{label: 'Nationality', value: 'Swiss'}, {label: 'Notice period', value: ''}]).id, 'notice');
  assert.equal(stillMissing(asked, []).id, 'nationality', 'a tie keeps the order of the catalogue');
  assert.equal(stillMissing(asked, null), null);
});

test('languages postings require count too, the most asked one named; a job found by its form and its posting counts once', () => {
  const jobs = [job(1, ['Languages']), job(2, ['Languages']), job(3, []), job(4, [], {status: 'applied'}), job(5, ['Notice period'])];
  const link = n => `https://jobs.example/${n}`, languages = {[link(1)]: ['de'], [link(2)]: ['de', 'fr'], [link(3)]: ['fr', 'de'], [link(4)]: ['fr'], [link(9)]: ['fr']};
  assert.deepEqual(askedFacts({jobs, languages}).map(({id, count, language, url}) => ({id, count, language, url})), [{id: 'languages', count: 3, language: 'de', url: link(1)}]);
  assert.equal(askedFacts({jobs, languages: {[link(1)]: ['de']}})[0].language, undefined, 'the forms asked more: their count, their words');
  assert.deepEqual(names(jobs.slice(2, 3), {languages}), [], 'one job is not enough');
  assert.deepEqual(names(jobs, {languages, never: ['languages']}), []);
});
