// Always on with the Mac on: our servers search, and the Mac does only its signed-in LinkedIn read, on schedule; imported by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {linkedinDue, startSchedule} from '../lib/schedule.js';
import {linkedinTurn, setBoardsStep, setLinkedinStep} from '../lib/search-beside.js';

const HOUR = 3600 * 1000;
const ago = hours => new Date(Date.now() - hours * HOUR).toISOString();   // clock: relative the schedule's due() reads the wall clock

// Why (1 Jan 2027): the owner's 15 Dec rule (a scheduled Find jobs on the Mac reads signed-in LinkedIn, at most twice a day) stopped happening for everyone with Always on.
test('server searches, Mac on: LinkedIn is read, nothing else is searched', async () => {
  const settings = {setupDone: true, lastSearchAt: ago(5), schedule: {mail: 0, insights: 'off'}}, story = [];
  const schedule = startSchedule({settings: () => settings}, {search: async () => { story.push('search'); }}, null,
    {firstCheck: 0, covered: async () => true, linkedin: async () => { story.push('linkedin'); settings.linkedinScheduledAt = new Date().toISOString(); }});   // clock: relative a read just now
  for (const end = Date.now() + 5000; !story.length && Date.now() < end;) await new Promise(done => setTimeout(done, 5));   // clock: relative a hang guard
  schedule.stop();
  assert.deepEqual(story, ['linkedin']);
  assert.equal(linkedinDue(settings), false);   // once per search time, although the Mac's own search stays "due" while it stands down
  assert.equal(linkedinDue({...settings, linkedinScheduledAt: ago(25)}), true);
  assert.equal(linkedinDue({...settings, lastSearchAt: ago(0), linkedinScheduledAt: undefined}), false);

  const read = [];
  setLinkedinStep(async () => { read.push('linkedin'); return {state: 'off'}; });
  setBoardsStep(async () => { read.push('boards'); return {state: 'off'}; });
  try {
    assert.equal(linkedinTurn({}, {turn: () => false}), null);   // today's two turns used up, signed out or paused: nothing runs
    await linkedinTurn({}, {turn: () => true})(() => {}, null);
    assert.deepEqual(read, ['linkedin']);   // not the job boards, and no engine search
  } finally { setLinkedinStep(null); setBoardsStep(null); }
});
