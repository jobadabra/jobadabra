// How long a run has worked (renderer/session-state.js sessionDuration), when its application has been open for days. Guard for the Technical log's pill.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sessionDuration} from '../../../renderer/session-state.js';

const NOW = Date.parse('2026-12-22T03:00:00Z'), days = new Date(NOW - (74 * 3600 + 54 * 60) * 1000).toISOString();

test('A130: a run reopened 27 s ago says 27 s, not the time since the application was first started', () => {
  assert.equal(sessionDuration({startedAt: days, background: {state: 'filling', runAt: NOW - 27000}}, NOW), '27s');
  assert.equal(sessionDuration({startedAt: days, needsYouSince: days, background: {state: 'filling', runAt: NOW - 27000}}, NOW), '27s', 'a hand-over before this run does not end it');
});
test('a run that was never reopened, and a Chrome session, count from their start', () => {
  const startedAt = new Date(NOW - 65000).toISOString();
  assert.equal(sessionDuration({startedAt, background: {state: 'filling', runAt: 0}}, NOW), '1m 05s');
  assert.equal(sessionDuration({startedAt}, NOW), '1m 05s');
  assert.equal(sessionDuration({startedAt, endedAt: new Date(NOW - 60000).toISOString()}, NOW), '5s');
});
