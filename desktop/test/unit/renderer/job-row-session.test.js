// A Jobs row whose job has an application at work (owner's screenshot, 18 Dec 2026: right after ⋯ → Full automation the row still said "Saved" with "Apply automatically"):
// its status is the pipeline's stage and its one button is Open, from the press on, never Apply. renderer/job-row-session.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rowSession} from '../../../renderer/job-row-session.js';

const queued = {id: 'fc5ce03b', kind: 'form', url: 'https://jobs.example/lyceum/1', status: 'done', background: {state: 'queued'}};

test('a pick still being queued (no session yet, the press in flight) already reads Filling, and its Open waits: never Apply', () => {
  assert.deepEqual(rowSession(null, {starting: true}), {stage: 'filling', label: 'Filling', tone: 'info', ready: false});
});

test('a queued session reads Filling in the pipeline\'s words, with Open ready', () => {
  assert.deepEqual(rowSession(queued), {stage: 'filling', label: 'Filling', tone: 'info', ready: true});
});

test('a session that waits for the person reads Needs you; one filled ahead reads Ready to send', () => {
  assert.equal(rowSession({...queued, status: 'running', background: {state: 'needs_user_handoff'}}).label, 'Needs you');
  assert.equal(rowSession({...queued, status: 'running', background: {state: 'ready_for_review', mode: 'fill'}}).label, 'Ready to send');
});

test('no session and nothing in flight: the row keeps its own status and Apply', () => {
  assert.equal(rowSession(null), null);
  assert.equal(rowSession(null, {starting: false}), null);
});
