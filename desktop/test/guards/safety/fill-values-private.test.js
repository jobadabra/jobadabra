// Guard: privacy — the values beside a fill's fields stay in the person's own store: never a password, a one-time code or a key, and nothing that reports to us reads a fill's record.
// Why (owner, 22 Dec 2026, Form fills: field -> value, "kept only in the person's own store, never passwords or codes").
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {runData, runRecord} from '../../../shared/app-core/extension.js';
import {notionExtras} from '../../../shared/app-core/extension-run-record.js';

const filled = (label, type = 'text') => ({label, type, outcome: 'filled', required: true, source: 'kit'});
const run = {url: 'https://jobs.example/a', started: '2026-12-22T10:00:00Z', ended: '2026-12-22T10:00:52Z',
  trace: [filled('Email'), filled('Choose a password'), filled('Code de vérification / verification code'), filled('Portfolio token'), filled('Note'), filled('City'), {label: 'Phone', outcome: 'left'}, filled('Gender')],
  values: [{label: 'Email', value: 'alex@example.com'}, {label: 'Choose a password', value: 'hunter2'}, {label: 'Code de vérification / verification code', value: '481516'}, {label: 'Portfolio token', value: 'abc'},
    {label: 'Note', value: 'sk1234567890abcdefghijklmnop'}, {label: 'Phone', value: '+41 00'}],
  debug: {form: [{field: 'c', label: 'City'}, {field: 'e', label: 'Email'}], answers: [{field: 'c', value: 'Geneva'}, {field: 'e', value: 'kit@example.com'}]}};

test('a secret is never recorded; what the page held wins over the answer given; an empty row has no value', () => {
  assert.deepEqual(runData(run).fields.map(row => row.value ?? null), ['alex@example.com', null, null, null, null, 'Geneva', null, null]);
  const record = runRecord(run, {}), kept = JSON.stringify([record, notionExtras(record.fields)]);   // the record, and what goes into the person's Notion row
  for (const secret of ['hunter2', '481516', 'sk1234567890']) assert.ok(!kept.includes(secret), secret);
});

test('nothing that reports to us reads a fill\'s record', () => {
  const lib = new URL('../../../lib/', import.meta.url);
  const reporting = fs.readdirSync(lib).filter(file => /sentry|telemetry|feedback|flow-health|report|analytics/.test(file) && file.endsWith('.js'));
  assert.ok(reporting.length >= 3, reporting.join());
  for (const file of reporting) assert.doesNotMatch(fs.readFileSync(new URL(file, lib), 'utf8'), /agent_runs|formFill\b|formFills\b|__jobadabraFieldValues|run\.values/, file);
});
