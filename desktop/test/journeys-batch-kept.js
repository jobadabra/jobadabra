// A journey scenario of Apply, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): a batch the person started ends, the app is closed and opened again, and the run is still there.
// Owner, 23 Dec 2026 (the Recent activity redesign, 3/3): how a batch ended lived in the window only, as a few numbers, and a restart forgot it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {recordBatch} from '../lib/apply-batch-record.js';
import * as pipeline from '../lib/pipeline.js';
import {applyRunView} from '../renderer/apply-run-model.js';

test('scenario: a batch ends and the app starts again: each job and why it did not start is still told, and Apply\'s own answer was not touched', async () => {
  const files = {}, open = () => ({readText: name => files[name], writeText: (name, text) => { files[name] = text; }, settings: () => ({}), secret: () => ''});
  const answer = Object.freeze({ok: true, outcomes: Object.freeze([{url: 'https://jobs.example.test/1', title: 'Platform Engineer', company: 'Example Works', status: 'started', session: 's1'},
    {url: 'https://jobs.example.test/2', title: 'SRE', company: 'Sample Labs', status: 'ineligible', reason: 'Needs a permit'}])});
  assert.equal(await recordBatch(open(), {asked: 2}, async () => answer), answer, 'the window gets the same answer, unchanged');
  const [run] = pipeline.runs(open());   // the next start reads the file
  assert.equal(run.kind, 'applyBatch');
  const told = JSON.stringify(applyRunView(run));
  for (const words of ['Platform Engineer', 'Example Works', 'SRE', 'Needs a permit']) assert.ok(told.includes(words), words);
  assert.ok(!files['runs.json'].includes('s1'), 'the session id is not kept');
});
