// How long a kept AI stop holds a start (owner's bug, 17 Dec 2026, via coordinator 27): an hour after the last real stop, for the AI in use only.
// The whole scenario (fill, next fill, Apply) is in test/journeys-ai-need.js. Guards lib/ai-paused.js pausedNow and notePaused.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {notePaused, pausedNow, PAUSE_HOLD_MS} from '../../../lib/ai-paused.js';

function gemini() {
  let settings = {aiEngine: 'gemini'};
  return {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }};
}

test('the hold ends an hour after the last stop; another AI in use is never held; a held stop is not stamped again', () => {
  const at = Date.parse('2026-12-17T10:00:00Z'), kept = {engine: 'gemini', reason: 'limit', at: new Date(at).toISOString()};
  assert.equal(pausedNow({aiPaused: kept}, 'gemini', at + PAUSE_HOLD_MS - 1), kept);
  assert.equal(pausedNow({aiPaused: kept}, 'gemini', at + PAUSE_HOLD_MS), null);
  assert.equal(pausedNow({aiPaused: kept}, 'openai', at), null);
  assert.equal(pausedNow({aiPaused: {...kept, reason: 'refused'}}, 'gemini', at), null, 'a refused key never holds: that verdict can be stale (e2e #4569)');
  const storage = gemini();
  notePaused(storage, {engine: 'gemini', answered: 0, stopped: 'limit'}, () => '2026-12-17T10:00:00.000Z');
  notePaused(storage, {engine: 'gemini', answered: 0, stopped: 'limit'}, () => '2026-12-17T10:01:00.000Z');
  assert.equal(storage.settings().aiPaused.at, '2026-12-17T10:00:00.000Z', 'within minutes: kept as it was');
  notePaused(storage, {engine: 'gemini', answered: 0, stopped: 'limit'}, () => '2026-12-17T10:30:00.000Z');
  assert.equal(storage.settings().aiPaused.at, '2026-12-17T10:30:00.000Z', 'a later real stop starts the hour again');
});
