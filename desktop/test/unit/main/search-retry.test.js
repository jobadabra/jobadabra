// A search that crashed at its start (the owner's 15 Dec 2026 10:00 search: "URLError: nodename nor servname provided" after 2 s) is tried again by the schedule, at most twice;
// one that ran counts as the slot's search as before. Guards lib/search-retry.js and its use in lib/pipeline-tasks.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {due} from '../../../lib/schedule.js';
import {RETRIES, searchDonePatch} from '../../../lib/search-retry.js';

const at = {startedAt: '2026-12-15T10:00:01.000Z', endedAt: '2026-12-15T10:00:03.000Z'};

test('a search that crashed before any result does not use the slot: the schedule still finds it due', () => {
  const settings = {setupDone: true, lastSearchAt: '2026-12-15T06:00:00.000Z', schedule: {search: 4}};
  const patch = searchDonePatch(settings, {code: 1, result: null, ...at});
  assert.deepEqual(patch, {searchRetries: 1, lastSearchOk: false});
  assert.equal(patch.lastSearchAt, undefined);
  assert.equal(due({...settings, ...patch}, Date.parse('2026-12-15T10:10:00.000Z')), true, 'still due after the crash');
});

test('at most twice: a third crash counts, and a search that ran or was stopped counts at once and resets the tries', () => {
  assert.equal(RETRIES, 2);
  assert.equal(searchDonePatch({searchRetries: 2}, {code: 1, result: null, ...at}).lastSearchAt, at.endedAt);
  assert.deepEqual(searchDonePatch({searchRetries: 1}, {code: 0, result: {ok: true}, ...at}), {lastSearchAt: at.endedAt, lastSearchStartedAt: at.startedAt, lastSearchOk: true, searchRetries: 0});
  assert.equal(searchDonePatch({}, {code: 1, result: {ok: false}, ...at}).lastSearchAt, at.endedAt, 'a search that wrote its result failed for real: it counts');
  assert.equal(searchDonePatch({}, {code: null, result: null, ...at}).lastSearchAt, at.endedAt, 'stopped by the person: it counts');
  assert.match(fs.readFileSync(new URL('../../../lib/pipeline-tasks.js', import.meta.url), 'utf8'), /saveSettings\(searchDonePatch\(/);
});

test('a first search that crashed still counts: with no lastSearchAt the schedule would never start it again', () => {
  const patch = searchDonePatch({setupDone: true}, {code: 1, result: null, ...at});
  assert.equal(patch.lastSearchAt, at.endedAt, 'the first search is kept, so the app leaves its "never searched" state');
  assert.equal(patch.lastSearchOk, false);
});
