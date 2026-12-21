// A Send with no result (A103): what the Applying screen lists and what the page's panel is told, from the session the app holds.
// Replays the owner's 0.9.85 report (21-22 Dec 2026): the application stood in Ready to send and in Needs you at once, and a press there could send it twice.
// Real: renderer/ready-groups.js, renderer/pipeline-stage.js, lib/review.js. No browser, no site, no owner data.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';
import {readyGroups} from '../renderer/ready-groups.js';
import {pipelineStage} from '../renderer/pipeline-stage.js';

const URL_ = 'https://jobs.example.test/apply/1';
const session = background => ({id: 'u1', url: URL_, company: 'Example', startedAt: '2026-12-21T09:00:00Z', background});
const page = () => ({url: `${URL_}#jobpilotto-fill=u1`, job: URL_, session: 'u1', tab: 3, total: 3, left: 0, watch: []});

test('J-unknown-send: a ready form, then a Send with no result: only Needs you, and the panel is told', () => {
  review._reset();
  const ready = session({mode: 'fill', state: 'ready_for_review', readyAt: 1});
  assert.deepEqual(readyGroups([], [ready]).submit.map(row => row.session?.id || row.id), ['u1'], 'before the press it is ready to send');
  const lost = session({mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, readyAt: 1, submittedAt: 2});
  assert.equal(readyGroups([], [lost]).submit.length, 0, 'nothing there offers Send');
  assert.equal(pipelineStage(lost), 'needs');
  assert.equal(review.report([lost], page()).session.resultUnknown, true, 'the page panel offers no Fill');
});
