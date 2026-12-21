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
