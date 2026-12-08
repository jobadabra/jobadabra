// Stored runs never show AI cost words in the window (owner, 8 Dec 2026: "Remove any \"AI cost ...\" shown in the app").
import test from 'node:test';
import assert from 'node:assert/strict';
import {runs, withoutCost} from '../../../lib/pipeline-queue.js';

test('a run logged with cost words reads without them', () => {
  const stored = [{summary: 'Insight sent (Claude Code, your plan)',
    message: 'Quiet run: nothing new from 0 feed(s); AI cost $0.000.\nScoring cost $0.0040 per job\nGmail check: 2 new email(s) read, 1 update(s) recorded.'}];
  const [run] = runs({readText: () => JSON.stringify(stored)});
  assert.equal(run.summary, 'Insight sent');
  assert.equal(run.message, 'Quiet run: nothing new from 0 feed(s).\nGmail check: 2 new email(s) read, 1 update(s) recorded.');
  assert.doesNotMatch(`${run.summary}\n${run.message}`, /AI cost|your plan|\$/);
});

test('text with no cost words is unchanged', () => {
  assert.equal(withoutCost('3 new and 1 changed job(s) from 40 feed(s).'), '3 new and 1 changed job(s) from 40 feed(s).');
  assert.equal(withoutCost(undefined), undefined);
});
