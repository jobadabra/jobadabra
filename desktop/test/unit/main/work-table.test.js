// The table the form filler reads is Your details' Nationality and zone rows as country codes, and nothing else: an older free line never enters it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {tableOf, workTable} from '../../../lib/work-table.js';

const zone = (label, value) => ({label, value, kind: 'per_country'});

test('nationality opens its zones, a saved row wins, and an older free line is not read', () => {
  const table = tableOf([{label: 'Nationality', value: 'Romania'}, zone('United Kingdom', 'no, needs sponsorship'), zone('United States', '❓'), {label: 'Are you authorised to work in the location of the role?', value: 'No'}]);
  assert.deepEqual(table.nationality, ['RO']);
  assert.deepEqual(table.rows.map(row => [row.codes.includes('DE'), row.codes.includes('GB'), row.status]), [[false, true, 'no, needs sponsorship'], [true, false, 'yes, freely']]);
});

test('nothing saved is an empty table, and a store that cannot be read is none', async () => {
  assert.deepEqual(tableOf([]), {nationality: [], rows: []});
  assert.equal(await workTable({settings: () => { throw new Error('unreadable'); }}), null);
});
