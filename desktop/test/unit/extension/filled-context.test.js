// Guard: privacy — the questions a form already answers go with an answer call as context (a chosen place tells which country a permit question is about, A157),
// and a contact detail, a file, a free-text answer, a long value or one that looks like an address, a link or a number never does.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {contextRows, openRows, withShown} from '../../../../extension/filled-context.js';

const row = (field, label, type = 'text', more = {}) => ({field, label, type, filled: true, ...more});
const FORM = [
  row('location', 'Location', 'combobox'), row('office', 'Which office?', 'select'), row('radio:remote', 'Remote?', 'radio'),
  row('email', 'Email', 'email'), row('phone', 'Phone', 'tel'), row('first_name', 'First name'), row('cv', 'CV', 'file'), row('why', 'Why us?', 'textarea'),
  row('pw', 'Password', 'password'), row('agree', 'I agree', 'checkbox'), row('terms', 'Terms', 'text', {legal: true}), row('city2', 'Your city'),
  row('sponsor', 'Will you need sponsorship?', 'select', {filled: false}),
];

test('only filled, plain questions are read for context: never a contact box, a file, a free-text answer, a password, a box, a consent or an open question', () => {
  const read = contextRows(FORM, new Set(['city2'])).map(each => each.field);
  assert.deepEqual(read, ['location', 'office', 'radio:remote']);
});

test('a short value is sent with its question; a long one, an address, a link or a number is not', () => {
  const rows = contextRows(FORM, new Set());
  const shown = {location: 'Zürich, Zurich, Switzerland', office: 'x'.repeat(81), 'radio:remote': 'Hybrid', city2: 'ada@example.test', email: 'ada@example.test'};
  assert.deepEqual(withShown(rows, shown), [{field: 'location', label: 'Location', value: 'Zürich, Zurich, Switzerland'}, {field: 'radio:remote', label: 'Remote?', value: 'Hybrid'}]);
  const odd = [row('a', 'A'), row('b', 'B'), row('c', 'C'), row('d', 'D')];
  assert.deepEqual(withShown(odd, {a: 'see https://example.test/x', b: '+41 79 123 45 67', c: 'me@example.test', d: '  '}), []);
});

test('a choice question nothing answers yet, and that this call does not ask, goes by its label only (the permit reading names the one it waits for)', () => {
  const form = [row('location', 'Location', 'select', {filled: false}), row('sponsor', 'Sponsorship?', 'select', {filled: false}), row('email', 'Email', 'email', {filled: false}),
    row('cv', 'CV', 'file', {filled: false}), row('agree', 'I agree', 'checkbox', {filled: false}), row('office', 'Office', 'select')];
  assert.deepEqual(openRows(form, [{field: 'sponsor'}], new Set()), [{field: 'location', label: 'Location'}]);
});
