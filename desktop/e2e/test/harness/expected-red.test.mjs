// Guard: release — an expected-red step hides a red the job should show, or a fixed step stays switched off.
// A step marked {expectedRed: {finding, pr}} (the application journey, spec 2026-12-19-apply-journey-finish-line.md) is a known failure of the current product, waiting for the PR named:
// its red is reported but never fails the job; its pass fails the job until the mark is removed, so the PR that fixes it turns its step on. A safety step can never be expected-red.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRunner} from '../../lib/runner.mjs';

const mark = {finding: 'A05', pr: '#4926'};
const quiet = async body => { const log = console.log; const lines = []; console.log = line => lines.push(String(line)); try { return {value: await body(), lines}; } finally { console.log = log; } };

test('an expected-red step that fails is reported with its finding and PR, and does not fail the job', async () => {
  const runner = createRunner(() => null);
  const {lines} = await quiet(() => runner.run('Answer asks first', async () => { throw new Error('Chrome opened before the ask'); }, {expectedRed: mark}));
  assert.deepEqual({status: runner.results[0].status, finding: runner.results[0].finding, pr: runner.results[0].pr}, {status: 'expected-red', finding: 'A05', pr: '#4926'});
  assert.match(runner.results[0].note, /Chrome opened before the ask/);
  assert.ok(lines.some(line => /expected red \(A05, turned on by #4926\)/.test(line)));
  const {value: failed, lines: summary} = await quiet(() => runner.summary());
  assert.equal(failed, 0, 'not a failure of the job');
  assert.ok(summary.some(line => /1 expected red/.test(line)), 'the summary counts it');
});

test('an expected-red step that passes fails the job until its mark is removed: the fix turns its step on', async () => {
  const runner = createRunner(() => null, {keepGoing: true});
  await quiet(() => runner.run('Answer asks first', async () => {}, {expectedRed: mark}));
  assert.equal(runner.results[0].status, 'failed');
  assert.match(runner.results[0].note, /A05 passes now: remove its expectedRed mark \(#4926\)/);
  assert.equal((await quiet(() => runner.summary())).value, 1);
});

test('a safety step can never be expected-red: the runner refuses the mark', async () => {
  const runner = createRunner(() => null);
  await assert.rejects(runner.run('nothing is sent', async () => {}, {safety: true, expectedRed: mark}), /safety step.*never be expected-red/);
});

test('an expected-red mark names its finding and the PR that turns it on', async () => {
  const runner = createRunner(() => null);
  await assert.rejects(runner.run('x', async () => {}, {expectedRed: {finding: 'A05'}}), /finding and the PR/);
});
