// Recent activity shows the Apply batch (owner, 18 Dec 2026, via coordinator 27): the restart pop-up said an apply preparation was under way, true (batch 2 at "tailor 2/2"),
// but Recent activity had no row for it, because it lists runs and the batch is not one. While a batch prepares it is one live row with its step and Stop; once it ended it is a run (lib/apply-batch-record.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyBarView, batchRowView} from '../../../renderer/activity-batch.js';
import {messages} from '../../../i18n/catalogs/pages/apply-batch.js';
import {SUPPORTED_LOCALES} from '../../../i18n/index.js';

const NOW = Date.parse('2026-12-18T10:13:30Z');
const preparing = {state: 'preparing', asked: 10, count: 10, kept: 10, left: {}, step: 'tailor', at: 2, total: 2, job: 'SRE · Glacier Labs', since: NOW - 20_000};

test('the owner\'s case: a batch at "tailor 2/2" is one live row with its step and Stop', () => {
  const row = batchRowView(preparing, NOW);
  assert.equal(row.live, true);
  assert.equal(row.name, 'Apply to jobs');
  assert.equal(row.what, 'Preparing your applications (10) · Tailoring CV 2 of 2: SRE · Glacier Labs');
  assert.deepEqual(row.pill, ['Preparing', 'info']);
  assert.equal(row.stop, true);
});

test('a batch that stopped or ended is a run of its own, never a second row; no batch, no row', () => {
  assert.equal(batchRowView({...preparing, state: 'stopped', byYou: true, stoppedAt: NOW}, NOW), null);
  assert.equal(batchRowView(null, NOW), null);
  assert.equal(batchRowView({...preparing, state: 'ended'}, NOW).stop, false, 'one the app\'s quit cut off has no record: its row stays');
});

test('every language has the row\'s words', () => {
  for (const locale of SUPPORTED_LOCALES) assert.ok(messages[locale]?.rowName, locale);
});

test('a running search or mail check keeps its own activity bar while an application prepares', () => {
  const state = {applyBatch: preparing};
  assert.match(applyBarView(state, NOW).note, /Glacier Labs/);
  assert.equal(applyBarView({applyBatch: {...preparing, state: 'check'}}, NOW), null);
});
