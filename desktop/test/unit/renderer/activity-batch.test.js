// Recent activity shows the Apply batch (owner, 18 Dec 2026, via coordinator 27): the restart pop-up said an apply preparation was under way, true (batch 2 at "tailor 2/2"),
// but Recent activity had no row for it, because it lists runs and the batch is not one. While a batch prepares it is one live row with its step and Stop; when it ends, its outcome.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyBarView, batchRowView, doneOf} from '../../../renderer/activity-batch.js';
import {messages} from '../../../i18n/catalogs/pages/apply-batch.js';
import {SUPPORTED_LOCALES} from '../../../i18n/index.js';

const NOW = Date.parse('2026-12-18T10:13:30Z');
const preparing = {state: 'preparing', asked: 10, count: 10, kept: 10, left: {}, step: 'tailor', at: 2, total: 2, job: 'SRE · Glacier Labs', since: NOW - 20_000};

test('the owner\'s case: a batch at "tailor 2/2" is one live row with its step and Stop', () => {
  const row = batchRowView(preparing, null, NOW);
  assert.equal(row.live, true);
  assert.equal(row.name, 'Apply to jobs');
  assert.equal(row.what, 'Preparing your applications (10) · Tailoring CV 2 of 2: SRE · Glacier Labs');
  assert.deepEqual(row.pill, ['Preparing', 'info']);
  assert.equal(row.stop, true);
});

test('a batch that ended says how it ended: started of asked, and the jobs it left', () => {
  const done = doneOf({ok: true, waitingForYou: 3, outcomes: [{status: 'started'}, {status: 'started'}, {status: 'ineligible'}]}, 5, NOW);
  const row = batchRowView(null, done, NOW);
  assert.equal(row.live, false);
  assert.equal(row.what, '2 of 5 applications started · Not taken again: 3 waiting for you in Applying.');
  assert.deepEqual(row.pill, ['Done', 'good']);
  assert.equal(row.stop, false);
  assert.equal(row.at, NOW);
  assert.equal(batchRowView(null, doneOf({ok: true, outcomes: [{status: 'started'}, {status: 'started'}]}, 2, NOW), NOW).what, '2 applications started');
  assert.deepEqual(batchRowView(null, doneOf({ok: false, error: 'x', outcomes: []}, 3, NOW), NOW).pill, ['Done', 'warn'], 'nothing started: a warning');
});

// Claude review on #4870: a batch opened in Chrome tabs answers {ok, jobs, message} with no outcomes (lib/apply.js openBatchInChrome); its tabs are the jobs started.
test('a batch opened in Chrome tabs counts its tabs as started, not "0 of N"', () => {
  const row = batchRowView(null, doneOf({ok: true, jobs: [{url: 'a'}, {url: 'b'}, {url: 'c'}, {url: 'd'}, {url: 'e'}], message: 'Opened 5 forms'}, 5, NOW), NOW);
  assert.equal(row.what, '5 applications started');
  assert.deepEqual(row.pill, ['Done', 'good']);
});

test('a stopped batch keeps its card\'s words; positive control: no batch and nothing done, no row', () => {
  assert.deepEqual(batchRowView({...preparing, state: 'stopped', byYou: true, stoppedAt: NOW}, null, NOW).pill, ['Preparing stopped', 'neutral']);
  assert.equal(batchRowView(null, null, NOW), null);
  assert.equal(batchRowView(null, doneOf({ok: true, outcomes: [{status: 'started'}]}, 1, NOW - 25 * 3600_000), NOW), null, 'a day later the outcome is history: the row goes');
});

test('every language has the row\'s words', () => {
  for (const locale of SUPPORTED_LOCALES) for (const key of ['rowName', 'finishedPill']) assert.ok(messages[locale]?.[key], `${locale}.${key}`);
});

test('a running search or mail check keeps its own activity bar while an application prepares', () => {
  const state = {applyBatch: preparing};
  assert.match(applyBarView(state, null, NOW).note, /Glacier Labs/);
  for (const kind of ['search', 'mail']) assert.equal(applyBarView(state, {kind}, NOW), null);
  assert.equal(applyBarView({applyBatch: {...preparing, state: 'check'}}, null, NOW), null);
});
