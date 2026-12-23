// An ended Apply batch is kept in run history (lib/apply-batch-record.js; owner, 23 Dec 2026): what is recorded, what is not, and that recording never changes or breaks the batch's answer.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {batchRun, recordBatch} from '../../../lib/apply-batch-record.js';
import {notice} from '../../../lib/run-history.js';

const AT = Date.parse('2026-12-23T10:00:00Z'), times = {startedAt: AT, endedAt: AT + 90_000};
const outcomes = [{url: 'https://jobs.example.test/1', title: 'Platform Engineer', company: 'Example Works', status: 'started', reason: '', session: 's1'},
  {url: 'https://jobs.example.test/2', title: 'SRE', company: 'Sample Labs', status: 'ineligible', reason: 'Needs a permit'}];

test('a batch is kept with each job, its state and why; the session id is not', () => {
  const run = batchRun({ok: true, outcomes, waitingForYou: 2}, {asked: 5, ...times});
  assert.deepEqual([run.kind, run.trigger, run.where, run.ok, run.endedAt], ['applyBatch', 'you', 'mac', true, '2026-12-23T10:01:30.000Z']);
  assert.deepEqual(run.batch, {asked: 5, waitingForYou: 2, jobs: [{status: 'started', title: 'Platform Engineer', company: 'Example Works', url: 'https://jobs.example.test/1'},
    {status: 'ineligible', title: 'SRE', company: 'Sample Labs', url: 'https://jobs.example.test/2', reason: 'Needs a permit'}]});
  assert.equal(notice(run, 'en'), null, 'the dialog said it already: no second notice');
});

test('Chrome tabs count as started; a stop says who stopped it', () => {
  assert.deepEqual(batchRun({ok: true, jobs: ['SRE · Sample Labs']}, times).batch.jobs, [{status: 'started', title: 'SRE', company: 'Sample Labs', url: ''}]);
  assert.equal(batchRun({ok: false, stopped: true}, {asked: 3, state: {state: 'stopped', byYou: true}, ...times}).stopped, 'you');
  const ai = batchRun({ok: false, stopped: true}, {asked: 3, state: {state: 'stopped', aiStop: true, error: 'No credit left'}, ...times});
  assert.deepEqual([ai.stopped, ai.batch.halted], [undefined, 'No credit left']);
});

test('held for the check, cancelled, or refused before any job: no run', () => {
  for (const answer of [{ok: true, check: {jobs: []}, outcomes}, {cancelled: true}, {ok: false, error: 'No browser'}, null]) assert.equal(batchRun(answer, times), null);
});

test('the batch\'s own answer always comes back, also when saving fails; a scheduled run is not recorded here', async () => {
  const answer = {ok: true, outcomes}, saved = [], said = [];
  const log = (_area, words) => said.push(words);
  assert.equal(await recordBatch({}, {asked: 2, save: run => saved.push(run), log}, async () => answer), answer);
  assert.equal(await recordBatch({}, {on: false, save: run => saved.push(run), log}, async () => answer), answer);
  assert.equal(await recordBatch({}, {save: () => { throw new Error('disk full'); }, log}, async () => answer), answer);
  assert.deepEqual([saved.length, said], [1, ['batch kept in run history', 'batch not kept in run history']]);
  await assert.rejects(recordBatch({}, {save: run => saved.push(run), log}, async () => { throw new Error('the start failed'); }), /the start failed/);
});
