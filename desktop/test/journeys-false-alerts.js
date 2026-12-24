// Apply alerts that were not failures, as the person met them (A298, 24 Dec 2026); imported by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReviewAnswers, formStands} from '../lib/review-answers.js';

test('scenario: a restart, the drawer opened while the form comes back, then again once it is sent: no "no answers" report, and a slow Send is no failed try (A298)', async () => {
  const ends = [], run = {state: 'queued'};
  const review = createReviewAnswers({page: async () => 'ws://127.0.0.1:9/devtools/page/A', stands: () => formStands(run), openCdp: async () => ({send: async () => ({}), on() {}, detach: async () => {}}),
    core: {readAnswers: async () => [], pageFacts: async () => ({left: []}), changedSince: () => []}, start: () => ({step() {}, end: (...said) => ends.push(said)})});
  for (const state of ['queued', 'filling']) { run.state = state; await review.read('s1'); }
  assert.deepEqual(ends, [], 'coming back');
  run.state = 'ready_for_review'; review.slow('s1');   // the person's Send, slow and taken
  run.state = 'receipt_confirmed'; await review.read('s1');
  assert.deepEqual(ends, [['ok', 'send-slow']]);
  run.state = 'needs_user_handoff'; await review.read('s2');
  assert.deepEqual(ends.at(-1), ['failed', 'review-no-answers'], 'a form that stands and shows nothing is still heard of');
});
