// Availability & compensation, one entry per fact (renderer/availability-view.js; A307, 24 Dec 2026): the other wordings fold under the fact, a salary per country is one table, two answers ask which is right. Everyone here is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {amountText, availabilityView} = await import('../../../renderer/availability-view.js');
const pay = (place, value, more = {}) => ({label: `Salary expectation, ${place}`, value, kind: 'salary', ...more});
const LINES = [{label: 'Notice period', value: '3 months', ways: ['What is your notice period?']}, pay('Switzerland', '118000 CHF/year'), pay('Germany', '85000 EUR/year'), {label: 'Minimum salary', value: '105000 CHF/year', kind: 'salary'}];

test('amounts read with their separators; any other text as it was saved', () => {
  assert.deepEqual(['118000 CHF/year', "118'000 CHF", '118.000 EUR/month net', 'CHF 110,000', '3 months', '95.50 EUR/hour'].map(amountText), ['118,000 CHF/year', '118,000 CHF', '118,000 EUR/month net', 'CHF 110,000', '3 months', '95.50 EUR/hour']);
});

test('one entry per fact, the other wordings folded, one table for a salary per country, no question when every fact has one answer', () => {
  const text = availabilityView(LINES).textContent;
  for (const words of ['Forms asked this in 1 other way', 'What is your notice period?', 'Switzerland118,000 CHF/year', 'Germany85,000 EUR/year', 'Minimum salary105,000 CHF/year']) assert.ok(text.includes(words), `${words} in ${text}`);
  assert.equal(text.split('Salary expectation').length, 2, 'the shared name once');
  assert.doesNotMatch(text, /Which is right/);
});

test('two answers: both shown, neither as the fact\'s value, and Use this says which one', () => {
  const picked = [], other = {label: 'Salary expectation in Switzerland', value: 'CHF 110,000', of: 'Salary expectation, Switzerland'};
  const view = availabilityView([...LINES, other], (fact, value) => picked.push([fact, value]));
  const text = view.textContent;
  for (const words of ['Switzerland2 answers', 'Salary expectation, Switzerland: you saved two answers. Which is right?', '118,000 CHF/year', 'CHF 110,000', 'Until you choose, both stay saved as they are.']) assert.ok(text.includes(words), `${words} in ${text}`);
  view.querySelectorAll('button')[1].click();
  assert.deepEqual(picked, [['Salary expectation, Switzerland', 'CHF 110,000']]);
});
