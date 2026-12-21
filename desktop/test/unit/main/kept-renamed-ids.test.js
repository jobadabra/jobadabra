// Guard: data — a page that renames its ids at each load must leave one kept answer per question, never the person's own replaced by ours (A152).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keptTheirs} from '../../../lib/kept-theirs.js';

const Q = 'How much AI infrastructure experience do you have?';
const one = (field, value, extra = {}) => ({field, label: Q, answer: {field, value, confidence: 'high', note: '', category: 'normal', use: 'fill', fact: 'none', link_box: 'none', ...extra}});

test('two loads of a page with new ids keep one entry for the question, the newest', () => {
  const first = keptTheirs(null, [one('a1_x', 'Used a little')], {byPerson: false, others: []});
  const second = keptTheirs({answers: first.answers, cleared: [], blanks: []}, [one('b2_x', 'Integrated and supported')], {byPerson: false, others: []});
  assert.deepEqual(second.answers.map(each => [each.label, each.answer.value]), [[Q, 'Integrated and supported']]);
});

test('the person\'s own answer is not replaced by one of ours under a new id', () => {
  const first = keptTheirs(null, [one('a1_x', 'Used a little', {mine: true})], {byPerson: true, others: []});
  const second = keptTheirs({answers: first.answers, cleared: [], blanks: []}, [one('b2_x', 'Integrated and supported')], {byPerson: false, others: []});
  assert.ok(second.answers.some(each => each.answer.mine && each.answer.value === 'Used a little'));
});

test('two fields that share a label in one read are both kept, and a person\'s own answer under an old id stays (review on #5157)', () => {
  const a = one('company_1', 'Acme'), b = one('company_2', 'Globex');
  const both = keptTheirs(null, [a, b], {byPerson: false, others: []});
  assert.deepEqual(both.answers.map(each => each.answer.value), ['Acme', 'Globex']);
  const mine = keptTheirs(null, [one('a1_x', 'Mine', {mine: true})], {byPerson: true, others: []});
  const next = keptTheirs({answers: mine.answers, cleared: [], blanks: []}, [one('b2_x', 'Theirs again')], {byPerson: true, others: []});
  assert.ok(next.answers.some(each => each.answer.value === 'Mine'), 'an older answer of the person stays under its id');
});
