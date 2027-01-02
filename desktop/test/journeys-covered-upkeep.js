// Always on on our servers: the Mac stands down from searching and still looks over its applications. Imported by journeys-linkedin-scheduled.js, so journeys.test.js runs it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startSchedule} from '../lib/schedule.js';

test('a computer covered by our servers does not search, and still looks over its applications', async () => {
  const story = [];
  const settings = {setupDone: true, lastSearchAt: new Date(Date.now() - 5 * 3600 * 1000).toISOString(), schedule: {mail: 0, insights: 'off'}};   // clock: relative to now, whenever this runs
  const schedule = startSchedule({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)}, {search: async () => { story.push('search'); }, upkeep: async () => { story.push('upkeep'); }}, null,
    {firstCheck: 0, covered: async () => true, online: async () => true});
  await new Promise(done => setTimeout(done, 100));
  schedule.stop();
  assert.deepEqual(story, ['upkeep']);
});
