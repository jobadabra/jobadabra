// The table the form filler reads is Your details' Nationality and zone rows as country codes, and nothing else: an older free line never enters it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answer, pending} from '../../../lib/details-review.js';
import * as sections from '../../../lib/profile-sections.js';
import {createStorage} from '../../../lib/storage.js';
import {rightsOf} from '../../../lib/work-rights.js';
import {askCountries, workTable} from '../../../lib/base-facts.js';
import {tableOf} from '../../../lib/work-table.js';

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

test('a country outside the zones is its own row; a line for a country inside a zone stays an older line', () => {
  const table = tableOf([zone('Canada', 'yes, freely'), zone('Germany', 'yes, freely')]);
  assert.deepEqual(table.rows, [{codes: ['CA'], status: 'yes, freely'}]);
  assert.deepEqual(rightsOf([zone('Canada', 'yes, freely')]).work_rights, ['Canada']);
});

test('a country a form asked about gets one unanswered row, once; a zone country, an unknown code and a saved row get none', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-work-table-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  assert.equal(await askCountries(storage, ['CA', 'DE', 'ZZ', 'CA']), 1);
  assert.equal(await askCountries(storage, ['CA']), 0);
  const lines = (await sections.read(storage)).eligibility;
  assert.deepEqual(lines.map(line => [line.label, line.value, line.kind]), [['Canada', '❓', 'per_country']]);
  assert.deepEqual(tableOf(lines).rows, [], 'still asked: no answer yet');
  const item = (await pending(storage)).find(each => each.details?.fact === 'Canada' || each.question === 'Canada');
  assert.equal(item?.format?.kind, 'per_country', 'asked in Fill your details with the three statuses');
  assert.equal((await answer(storage, item.key, 'yes, freely')).ok, true);
  assert.deepEqual((await workTable(storage)).rows, [{codes: ['CA'], status: 'yes, freely'}], 'the answer is the row');
  await sections.save(storage, 'eligibility', [{label: 'Canada', value: 'no, needs sponsorship', kind: 'per_country'}]);
  assert.deepEqual((await workTable(storage)).rows, [{codes: ['CA'], status: 'no, needs sponsorship'}]);
});
