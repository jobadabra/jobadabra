// Guard: privacy and money — what the phone is told of a filled form (ready-fill/review.mjs): without it a private value could be kept on our server, or a guess shown as the person's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewOf, showsPrivate} from '../../../ready-fill/review.mjs';

const row = (label, value, more = {}) => ({label, value, kind: 'text', readable: true, required: true, ...more});
const said = (label, more = {}) => ({label, outcome: 'filled', source: 'kit', reason: '', low: '', category: 'normal', fact: '', ...more});

test('a private value is never kept, whatever put it there', () => {
  const out = reviewOf({after: [row('Disability', 'None'), row('Criminal record', 'No'), row('Bank account number', 'CH93 0076')],
    trace: [said('Disability', {category: 'demographic'}), said('Criminal record', {category: 'legal'})]});
  assert.deepEqual(out.map(each => [each.state, each.value]), [['yours', ''], ['yours', ''], ['yours', '']]);
});

test('what the box held before the fill is the page\'s, and only the person\'s own details count as saved', () => {
  const out = reviewOf({before: [row('Newsletter', 'on', {kind: 'tick'})], after: [row('Newsletter', 'on', {kind: 'tick'}), row('City', 'Bern'), row('Employer', 'Acme'), row('Employer', '')],
    trace: [said('Newsletter', {source: 'your consent setting'}), said('City', {source: 'your details', low: 'low confidence'}), said('Employer', {source: 'your CV', reason: 'from your CV: check it'})]});
  assert.deepEqual(out.map(each => each.state), ['page', 'guess', 'guess', 'missing']);
});

test('a choice question carries its choices to the phone, a private or unread one none', () => {
  const out = reviewOf({after: [row('Notice period', '', {kind: 'choice', options: ['1 month', '3 months']}), row('Office', ''), row('Gender', '', {kind: 'choice', options: ['A', 'B']}), row('City', 'Bern')],
    trace: [said('Office', {outcome: 'left', options: ['Zurich', 'Geneva']}), said('Gender', {category: 'demographic', options: ['A', 'B']})]});
  assert.deepEqual(out.map(each => [each.kind, each.options]), [['choice', ['1 month', '3 months']], ['choice', ['Zurich', 'Geneva']], ['choice', undefined], ['text', undefined]]);
  assert.equal(reviewOf({after: [row('Office', '')], trace: [said('Office', {outcome: 'left', options: ['a'.repeat(120), 'b']})]})[0].options, undefined);   // cut by the record
  assert.equal(reviewOf({after: [row('Office', '')], trace: [said('Office', {outcome: 'left', options: Array.from({length: 300}, (_, at) => `o${at}`)})]})[0].options, undefined);   // a full record may be a cut one
});

test('a long question cut short in the fill\'s record is still matched', () => {
  const long = 'Please tell us whether you have ever worked for this company or any of its subsidiaries before';
  const [out] = reviewOf({after: [row(long, 'No')], trace: [said(long.slice(0, 60), {source: 'standard answer'})]});
  assert.equal(out.state, 'saved');
});

test('a form showing a private answer is not pictured: the list hides it, a picture would not', () => {
  const trace = [said('Disability', {category: 'demographic'})];
  assert.equal(showsPrivate([row('City', 'Bern'), row('Disability', 'None')], trace), true);
  assert.equal(showsPrivate([row('Bank account number', 'CH93 0076')], []), true);
  assert.equal(showsPrivate([row('Disability', '', {readable: false})], trace), true);
  // Empty private boxes, and a password the browser draws as dots, show nothing.
  assert.equal(showsPrivate([row('City', 'Bern'), row('Disability', ''), row('Password', 'x', {type: 'password'})], trace), false);
});

test('a picture never holds a field the list hides', () => {
  const cases = [
    {after: [row('City', 'Bern'), row('Notes', 'held', {readable: false})], trace: []},   // unread: hidden in the list
    {after: [row('City', 'Bern')], trace: [said('Criminal record', {category: 'legal'})]},   // typed, but the reading did not find the box
    {after: [], trace: [said('Disability', {category: 'demographic'})]},   // the page could not be read after the fill
    {after: [row('Disability', 'None')], trace: [said('Disability', {category: 'demographic'})]},
  ];
  for (const given of cases) assert.equal(showsPrivate(given.after, given.trace), true, JSON.stringify(given));
  // Whatever the list hides and the page holds, there is no picture.
  for (const given of cases) if (reviewOf(given).some(field => ['yours', 'unread'].includes(field.state))) assert.equal(showsPrivate(given.after, given.trace), true);
  assert.equal(showsPrivate([row('City', 'Bern')], [said('Disability', {category: 'demographic', outcome: 'left'})]), false);
});
