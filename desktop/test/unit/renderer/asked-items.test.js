// A01 2/2 (owner, 19 Dec 2026: "Build it (Recommended)" on the drawer render): the drawer asks each thing once, in one numbered list, with the control its kind needs.
// Fictional labels, no page, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {askedItems} from '../../../renderer/asked-items.js';

const labels = items => items.map(item => item.label);

test('each question is listed once, in the form\'s order, whichever lists of the report name it', () => {
  const state = {pending: ['Location (city, country) *', 'Do you live near the office?', 'Privacy policy'], missing: ['Location (city, country)'], manual: ['Privacy policy'], personalChoices: ['Do you live near the office?']};
  assert.deepEqual(labels(askedItems(state)), ['Location (city, country)', 'Do you live near the office?', 'Privacy policy']);
});

test('an agreement the pending list leaves out is still asked, so the count is the number of rows ("Check these 5" sat above 6)', () => {
  const items = askedItems({pending: ['Notice period'], manual: ['I agree']});
  assert.deepEqual(items.map(item => [item.label, item.kind]), [['Notice period', 'text'], ['I agree', 'tick']]);
});

test('a field with its own options carries them, and a rejecting question is marked', () => {
  const [visa, source] = askedItems({pending: ['Do you need a visa?', 'How did you hear about us?'], knockouts: ['Do you need a visa?'],
    choices: [{label: 'Do you need a visa?', options: ['Yes', 'No']}, {label: 'How did you hear about us?', options: ['Careers page', 'A friend', 'Other']}]});
  assert.deepEqual([visa.kind, visa.options, visa.knockout], ['choice', ['Yes', 'No'], true]);
  assert.deepEqual([source.kind, source.options.length, source.knockout], ['choice', 3, false]);
});

test('what the drawer cannot take is shown in the page: a file, a secret, fields the page did not name', () => {
  const items = askedItems({pending: ['Resume/CV', 'Password', '3 more fields']});
  assert.deepEqual(items.map(item => item.kind), ['page', 'page', 'page']);
  assert.equal(items[2].unnamed, 3);
});

test('a proposed value comes with its field, a guess said as one; a personal choice gets none', () => {
  const state = {pending: ['Time zone', 'Gender'], personalChoices: ['Gender'], proposals: [{label: 'Time zone', value: 'Central European Time', guess: true}, {label: 'Gender', value: 'Woman'}]};
  const [zone, gender] = askedItems(state);
  assert.deepEqual([zone.suggested, zone.guess], ['Central European Time', true]);
  assert.equal(gender.suggested, '');
});

test('a sign-in page, an empty report and no report ask nothing', () => {
  assert.deepEqual(askedItems({account: true, pending: ['Email']}), []);
  assert.deepEqual(askedItems({}), []);
  assert.deepEqual(askedItems(null), []);
});

test('two different fields with one label are both listed, answered in the form: their label cannot say which is meant', () => {
  const items = askedItems({pending: ['Start date', 'City', 'Start date *'], missing: ['Start date'], manual: ['City']});
  assert.deepEqual(items.map(item => [item.label, item.kind]), [['Start date', 'page'], ['City', 'tick'], ['Start date', 'page']]);
});
