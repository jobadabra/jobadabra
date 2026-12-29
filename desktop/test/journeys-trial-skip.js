// A search the free trial skips, as one journey (registered by journeys.test.js): the engine's line and stopped exit code through the search's steps to what the person is told.
// Why (23 Dec 2026): the engine ended 0 with no row, and the app said "done" and "Application prepared" for runs that never happened.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {searchSteps} from '../lib/search-steps.js';
import {notice} from '../lib/run-history.js';
import {skippedBy} from '../renderer/run-skipped.js';
import {doneTitle, runStatus} from '../renderer/run-status.js';
import {notifyEnv} from '../lib/notify-channel.js';
import {searchEnding} from '../lib/search-flow.js';

const words = 'Free trial over: this search did not run on this computer. Get Pro to continue.';

test('scenario: the free trial is over: a scheduled search is told as not run, with its reason, and nothing follows it', async () => {
  const log = [], asked = [], storage = {settings: () => ({}), saveSettings: () => {}, secret: () => '', path: name => name, readText: () => ''};
  const done = await searchSteps(storage, line => log.push(line), 'run', 'schedule', async (_storage, args, onLine) => { asked.push(args[1]); onLine(`⚠️ ${words}`); return {code: 3, result: {}}; });
  const run = {id: 1, kind: 'search', trigger: 'schedule', where: 'mac', ok: done.code === 0, skipped: skippedBy(log)};
  assert.deepEqual([asked, run.ok, run.skipped], [['daily'], false, words]);
  assert.deepEqual([runStatus(run, false), doneTitle('Find jobs', run), notice(run).body], [['Not run', 'warn'], 'Find jobs', words]);
});

// Why (29 Dec 2026): a founder licence over the free allowance had their scheduled search skipped, then told as a failed one.
test('scenario: a licensed person with e-mail notices searches on this computer: the run carries the licence; a run the free plan skips is not a failed search', () => {
  const settings = {notifyEmail: 'a@b.co', notifyBy: ['email'], license: {key: 'JPL.fake'}, emailConsent: {at: '2026-12-01T00:00:00.000Z'}};
  const storage = {settings: () => settings, saveSettings: () => {}, secret: name => (name === 'JOBADABRA_TRIAL_KEY' ? 'JPF1.install-0001.tok' : '')};
  const env = notifyEnv(storage);
  assert.deepEqual([env.JOBADABRA_TRIAL_KEY, env.JOBADABRA_LICENSE_KEY], ['JPF1.install-0001.tok', 'JPL.fake']);
  assert.equal(searchEnding({ok: false, notRun: true, log: [words]}).outcome, 'cancelled');
});
