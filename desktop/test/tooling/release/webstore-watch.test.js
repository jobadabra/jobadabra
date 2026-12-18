// Guard: release — without the daily check, a Chrome Web Store that stays behind the latest stable is seen only when a user's card says "on its way" for days.
// The daily Chrome Web Store check (owner, 18 Dec 2026, via coordinator 27, "All three"): the store's version against the latest stable's extension; resubmitted once when
// nothing of ours is in review, said on Telegram when it is still not live after the review time. The rule is pure; the store and the tags are fakes here.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {REVIEW_DAYS, watchVerdict} from '../../../../tools/webstore-watch.mjs';

const channel = crxVersion => ({distributionChannels: [{deployPercentage: 100, crxVersion}]});
const status = ({published, submitted, submittedState = 'PENDING_REVIEW', takenDown = false} = {}) => ({takenDown,
  ...(published ? {publishedItemRevisionStatus: {state: 'PUBLISHED', ...channel(published)}} : {}),
  ...(submitted ? {submittedItemRevisionStatus: {state: submittedState, ...channel(submitted)}} : {})});
const DAY = 24 * 3600 * 1000, fresh = {stableForMs: DAY, resubmitted: false, alerted: false}, late = {...fresh, stableForMs: (REVIEW_DAYS + 1) * DAY};

test('the store has the stable\'s extension (or newer): nothing to do', () => {
  assert.equal(watchVerdict(status({published: '0.9.815'}), '0.9.815', late).act, 'none');
  assert.equal(watchVerdict(status({published: '0.9.820'}), '0.9.815', late).act, 'none');
});

test('behind with nothing of ours in review: resubmitted once, then said when still behind after the review time', () => {
  assert.equal(watchVerdict(status({published: '0.9.810'}), '0.9.815', fresh).act, 'resubmit');
  assert.equal(watchVerdict(status({published: '0.9.810'}), '0.9.815', {...fresh, resubmitted: true}).act, 'none', 'once only; the review time has not passed');
  assert.equal(watchVerdict(status({published: '0.9.810'}), '0.9.815', {...late, resubmitted: true}).act, 'alert');
});

test('another version in review held ours back (decide "wait"): once it is done, ours is resubmitted', () => {
  assert.equal(watchVerdict(status({published: '0.9.810', submitted: '0.9.812'}), '0.9.815', fresh).act, 'none', 'still in review: nothing to send yet');
  assert.equal(watchVerdict(status({published: '0.9.812', submitted: '0.9.812', submittedState: 'PUBLISHED'}), '0.9.815', fresh).act, 'resubmit');
});

test('ours in review: waits for the review time, then is said once', () => {
  const inReview = status({published: '0.9.810', submitted: '0.9.815'});
  assert.equal(watchVerdict(inReview, '0.9.815', fresh).act, 'none');
  assert.equal(watchVerdict(inReview, '0.9.815', late).act, 'alert');
  assert.equal(watchVerdict(inReview, '0.9.815', {...late, alerted: true}).act, 'none', 'said once per version');
});

test('a rejection or a take-down is said at once, once', () => {
  assert.equal(watchVerdict(status({published: '0.9.810', submitted: '0.9.815', submittedState: 'REJECTED'}), '0.9.815', fresh).act, 'alert');
  assert.equal(watchVerdict(status({published: '0.9.810', takenDown: true}), '0.9.815', fresh).act, 'alert');
  assert.equal(watchVerdict(status({published: '0.9.810', takenDown: true}), '0.9.815', {...fresh, alerted: true}).act, 'none');
});
