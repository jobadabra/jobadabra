// Runs never show AI cost words in the window, and the stored records keep their text (owner, 8 Dec 2026: "Remove any \"AI cost ...\" shown in the app").
import test from 'node:test';
import assert from 'node:assert/strict';
import {runs} from '../../../lib/pipeline-queue.js';
import {shownRuns, withoutCost} from '../../../lib/run-rows.js';

const stored = [{summary: 'Insight sent (Claude Code, your plan)',
  message: 'Quiet run: nothing new from 0 feed(s); AI cost $0.000.\nScoring cost $0.0040 per job\nGmail check: 2 new email(s) read, 1 update(s) recorded.'}];

test('a run logged with cost words is shown without them', () => {
  const [run] = shownRuns(stored);
  assert.equal(run.summary, 'Insight sent');
  assert.equal(run.message, 'Quiet run: nothing new from 0 feed(s).\nGmail check: 2 new email(s) read, 1 update(s) recorded.');
  assert.doesNotMatch(`${run.summary}\n${run.message}`, /AI cost|your plan|\$/);
});

test('the stored history is read as written (rewrites of runs.json keep it)', () => {
  assert.deepEqual(runs({readText: () => JSON.stringify(stored)}), stored);
});

test('text with no cost words is unchanged', () => {
  assert.equal(withoutCost('3 new and 1 changed job(s) from 40 feed(s).'), '3 new and 1 changed job(s) from 40 feed(s).');
  assert.equal(withoutCost(undefined), undefined);
});
