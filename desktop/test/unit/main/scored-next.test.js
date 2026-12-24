// A search whose scores were left to the queue says "none scored yet: they are scored next" only when that queue really starts (A306, 24 Dec 2026, coordinator 27).
import test from 'node:test';
import assert from 'node:assert/strict';
import {queueMax, scoredNext} from '../../../lib/pipeline-tasks.js';

test('the queue starts: the warning says the jobs are scored next; it does not start: the warning stays', () => {
  const said = ['769 job(s) waiting, none scored this run', '3 feed(s) failed: A, B, C.'];
  assert.deepEqual(scoredNext(said, queueMax({left: 769, scored: 0, stopped: false, ai: true}) > 0), ['769 job(s) waiting, none scored yet: they are scored next', '3 feed(s) failed: A, B, C.']);
  for (const no of [{left: 769, scored: 0, stopped: true, ai: true}, {left: 769, scored: 0, stopped: false, ai: false}, {left: 0, scored: 0, stopped: false, ai: true}]) {
    assert.deepEqual(scoredNext(said, queueMax(no) > 0), said, JSON.stringify(no));
  }
});
