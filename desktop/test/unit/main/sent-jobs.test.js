// Guard: data — without the app's own record of what was sent, the Gmail check cannot tell which of an employer's jobs a receipt is about (A189).
import assert from 'node:assert/strict';
import test from 'node:test';
import {noteSent, sentEnv} from '../../../lib/sent-jobs.js';

const NOW = Date.UTC(2026, 11, 22, 7, 12), DAY = 24 * 3600000;

test('the last sends go to the check as {url, at}; old ones are dropped, a job sent again keeps its latest time', () => {
  const kept = {}, storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  assert.deepEqual(sentEnv(storage, NOW), {});
  noteSent(storage, 'https://jobs.example/old', NOW - 6 * DAY);
  noteSent(storage, 'https://jobs.example/a', NOW - DAY);
  noteSent(storage, 'https://jobs.example/a', NOW);
  assert.deepEqual(JSON.parse(sentEnv(storage, NOW).JOBADABRA_SENT), [{url: 'https://jobs.example/a', at: '2026-12-22T07:12:00.000Z'}]);
  assert.equal(kept.sentJobs.length, 1);
});

test('a record that cannot be saved never undoes Applied: noteSent does not throw', () => {
  noteSent({settings: () => ({}), saveSettings: () => { throw new Error('store busy'); }}, 'https://jobs.example/a', NOW);
});
