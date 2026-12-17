// The owner's 15 Dec 2026 10:00 scheduled search (coordinator 27, 17 Dec), registered by journeys.test.js: a DNS blip crashed it after 2 s before any result; the next check
// of the schedule finds the search still due and runs it again, and the good run clears "Last refresh had problems" (renderer/pages/activity-render.js reads lastSearchOk).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {due} from '../lib/schedule.js';
import {searchDonePatch} from '../lib/search-retry.js';
import {createStorage} from '../lib/storage.js';

test('scenario: a network blip crashes the 10:00 search at its start; the 10:10 check runs it again and the footer is clean', () => {
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-search-retry-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({setupDone: true, lastSearchAt: '2026-12-15T06:00:00.000Z', lastSearchOk: true, schedule: {search: 4}});
  const ten = Date.parse('2026-12-15T10:00:01.000Z');
  assert.ok(due(storage.settings(), ten), 'the 10:00 search is due');
  storage.saveSettings(searchDonePatch(storage.settings(), {code: 1, result: null, startedAt: '2026-12-15T10:00:01.000Z', endedAt: '2026-12-15T10:00:03.000Z'}));   // URLError: nodename nor servname
  assert.equal(storage.settings().lastSearchOk, false, 'the footer says it had problems for now');
  assert.ok(due(storage.settings(), Date.parse('2026-12-15T10:10:00.000Z')), 'the 10:10 check still finds it due');
  storage.saveSettings(searchDonePatch(storage.settings(), {code: 0, result: {ok: true}, startedAt: '2026-12-15T10:10:00.000Z', endedAt: '2026-12-15T10:13:00.000Z'}));
  assert.deepEqual([storage.settings().lastSearchOk, storage.settings().lastSearchAt, storage.settings().searchRetries], [true, '2026-12-15T10:13:00.000Z', 0]);
  assert.ok(!due(storage.settings(), Date.parse('2026-12-15T10:20:00.000Z')), 'and the slot is used now');
});
