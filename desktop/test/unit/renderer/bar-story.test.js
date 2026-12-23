// The bottom bar tells one story at a time: the order, and what is never news (renderer/bar-story.js; owner, 23 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {barStory, isNews, JUST_MS, NEWS_MS} from '../../../renderer/bar-story.js';

const now = Date.parse('2026-12-23T12:00:00Z'), ago = ms => new Date(now - ms).toISOString();
const ended = (id, ms, more = {}) => ({id, kind: 'search', ok: true, new: 22, startedAt: ago(ms + 60000), endedAt: ago(ms), ...more});
const live = (id, ms) => ({id, kind: 'mail', startedAt: ago(ms)});
const story = input => { const {kind, run, block, more} = barStory({now, ...input}); return [kind, run?.id ?? block ?? null, more]; };

test('a check that found nothing is never news; one that failed is; a run you stopped is not', () => {
  assert.equal(isNews(ended(1, 0, {new: 0})), false);
  assert.equal(isNews({id: 2, kind: 'mail', ok: true, updates: []}), false);
  assert.equal(isNews({id: 3, kind: 'mail', ok: true, updates: ['a reply']}), true);
  assert.equal(isNews(ended(4, 0, {ok: false})), true);
  assert.equal(isNews({id: 6, kind: 'search', ok: true, skipped: 'Your free trial is over.'}), true);
  assert.equal(isNews(ended(5, 0, {ok: false, stopped: 'you'})), false);
});

test('what just ended comes first for 8 seconds, then the running task, the last started first', () => {
  const running = [live(10, 90000), live(11, 5000)];
  assert.deepEqual(story({running, runs: [ended(1, JUST_MS - 1)]}), ['ended', 1, 2]);
  assert.deepEqual(story({running, runs: [ended(1, JUST_MS)]}), ['running', 11, 2]);
});

test('what is blocked stays above old news; news goes once opened or after two hours', () => {
  const runs = [ended(1, 60000), ended(2, 120000)];
  assert.deepEqual(story({runs, blocked: ['offline']}), ['blocked', 'offline', 2]);
  assert.deepEqual(story({runs}), ['news', 1, 1]);
  assert.deepEqual(story({runs, opened: new Set([1])}), ['news', 2, 0]);
  assert.deepEqual(story({runs: [ended(1, NEWS_MS)]}), ['quiet', null, 0]);
});

test('the run the open panel shows is left out; an Apply batch comes after a running task; nothing yet is its own story', () => {
  assert.deepEqual(story({running: [live(10, 1000)], runs: [ended(1, 60000)], showing: 10}), ['news', 1, 0]);
  assert.deepEqual(story({running: [live(10, 1000)], applying: {}}), ['running', 10, 1]);
  assert.deepEqual(story({applying: {}}), ['applying', null, 0]);
  assert.deepEqual(story({}), ['first', null, 0]);
});
