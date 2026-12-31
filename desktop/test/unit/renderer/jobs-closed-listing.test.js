// A job its own check found closed leaves New, All matches and their counts, and is listed under Closed (a user's report, 30 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {listedAsClosed} from '../../../renderer/open-to-apply.js';
import {jobCounts, matchSplit, toReview, byFilter, statusPill, takenDown} from '../../../renderer/jobs-view.js';
import {countFor} from '../../../renderer/jobs-filters.js';
import {columnOf} from '../../../renderer/jobs-board-rules.js';

const gone = {unreadable: true, why: 'posting_gone'};
const row = (url, over = {}) => ({url, status: 'unreviewed', stage: '', fit: 82, ...over});

test('a new or saved job found closed is listed as Closed and leaves New, All matches and the counts', () => {
  const jobs = [row('a'), row('b', {check: gone}), row('c', {status: 'saved', stage: 'Saved', check: gone})].map(listedAsClosed);
  assert.deepEqual(jobs.map(columnOf), ['', 'Closed', 'Closed']);
  assert.equal(statusPill(jobs[1]).label, 'Closed');
  assert.equal(toReview(jobs), 1);
  assert.equal(byFilter(jobs, 'all').length, 1);
  assert.equal(jobCounts({jobs}).total, 1);
  assert.deepEqual(matchSplit({jobs}, jobs), {strong: 1, below: 0, unscored: 0});
});

test('an application under way or sent is never moved, and a check that found the form leaves the row as it is', () => {
  for (const job of [row('a', {stage: 'Applying', check: gone}), row('b', {status: 'applied', stage: 'Applied', check: gone}), row('c', {check: {simple: true}}), row('d')]) assert.equal(listedAsClosed(job), job);
});

test('a job closed by its check is never counted as dismissed or new, and raises no takedown pop-up', () => {
  const before = [row('a', {status: 'saved', stage: 'Saved'}), row('b')], after = before.map(job => listedAsClosed({...job, check: gone}));
  for (const id of ['dismissed', 'open']) assert.equal(countFor(after, id), 0, id);
  assert.equal(byFilter(after, 'dismissed').length, 0);
  assert.equal(countFor(after, 'view:closed'), 2);
  assert.deepEqual(takenDown(before, after), []);
});
