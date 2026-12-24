// The search the app catches up after a restart, as the owner met it (A306, 24 Dec 2026): busy start-up, then names that resolve while our site does not answer; imported by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startSchedule} from '../lib/schedule.js';

test('scenario: a restart with start-up reads running and a network that does not answer: the caught-up search waits for both, then runs once with its whole time (A306)', async () => {
  const settings = {setupDone: true, lastSearchAt: new Date(Date.now() - 5 * 3600 * 1000).toISOString(), schedule: {mail: 0, insights: 'off'}}, story = [];   // clock: relative the schedule's due() reads the wall clock: 5 h ago is due
  let now = 0, engines = 3, siteUp = false;
  const schedule = startSchedule({settings: () => settings}, {search: async () => { story.push(`search at ${now / 1000} s`); settings.lastSearchAt = new Date().toISOString(); }}, null, {   // clock: relative a search just now is no longer due
    firstCheck: 0, retryMs: 5, clock: () => now, online: async () => true,
    settled: () => { if (engines > 0) engines -= 1; return engines === 0; },
    answers: async () => { if (now >= 20000) siteUp = true; story.push(siteUp ? 'site answers' : 'site silent'); return siteUp; },
    pause: async ms => { now += ms; }});
  for (const end = Date.now() + 5000;   // clock: relative a hang guard for the scenario's own loop
       !story.some(line => line.startsWith('search')) && Date.now() < end;) await new Promise(done => setTimeout(done, 5));
  schedule.stop();
  assert.ok(story.includes('site silent'), 'it waited for our site');
  assert.equal(story.filter(line => line.startsWith('search')).length, 1, 'one search');
  assert.ok(story.indexOf('site answers') < story.findIndex(line => line.startsWith('search')), 'only after our site answered');
});
