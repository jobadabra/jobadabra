// Guard: release — without it one record with an unreadable time throws while a page is drawn, and the person sees the page half empty.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {date} from '../../../i18n/format.js';

test('a missing or unreadable time is blank, never an error', t => {
  const said = t.mock.method(console, 'warn', () => {});
  for (const value of [undefined, '', 'made-up', Number.NaN, new Date('no')]) assert.equal(date(value, {hour: '2-digit'}), '');
  assert.equal(said.mock.callCount(), 5);
});
test('a real time is still written', () => {
  assert.equal(date('2027-01-02T12:00:00Z', {year: 'numeric', timeZone: 'UTC'}), '2027');
});
