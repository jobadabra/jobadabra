// Always on with the Mac on: our servers search, and the Mac does only its signed-in LinkedIn read, on schedule; imported by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {linkedinRead} from '../lib/pipeline-tasks.js';
import {linkedinDue, startSchedule} from '../lib/schedule.js';
import './journeys-covered-upkeep.js';   // the same covered Mac: what else it still does itself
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
  setLinkedinStep(async (signal, onLine, ended, opening) => { if (opening()) read.push('linkedin'); return {state: 'off'}; });
  setBoardsStep(async () => { read.push('boards'); return {state: 'off'}; });
  try {
    assert.equal(linkedinTurn({}, {allowed: () => false}), null);   // today's two turns used up, signed out or paused: nothing runs
    await linkedinTurn({}, {allowed: () => true, turn: () => true})(() => {}, null);
    assert.deepEqual(read, ['linkedin']);   // not the job boards, and no engine search
  } finally { setLinkedinStep(null); setBoardsStep(null); }
});

// Why (#5590): the turn and the time were taken before the read started, so a Mac busy at that time each day would never have read LinkedIn.
test('busy at the scheduled time: LinkedIn is read later the same day, still at most twice', async () => {
  const settings = {setupDone: true, lastSearchAt: ago(5), schedule: {mail: 0}};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch)};
  let used = 0, busy = true, visits = 0;
  const turn = () => linkedinTurn(storage, {allowed: () => used < 2, turn: () => (used < 2 ? (used += 1, true) : false)});
  const start = async (s, kind, onLine, doWork) => (busy ? {ok: true, joined: true} : {ok: await doWork(() => {}, null)});
  setLinkedinStep(async (signal, onLine, ended, opening) => { if (opening()) visits += 1; return {state: 'off'}; });
  try {
    await linkedinRead(storage, () => {}, 'schedule', {start, turn});
    assert.deepEqual([used, linkedinDue(settings)], [0, true]);   // nothing spent, still owed
    busy = false;
    await linkedinRead(storage, () => {}, 'schedule', {start, turn});
    assert.deepEqual([used, visits, linkedinDue(settings)], [1, 1, false]);
    for (let n = 0; n < 3; n++) await linkedinRead(storage, () => {}, 'schedule', {start, turn});
    assert.deepEqual([used, visits], [2, 2]);
  } finally { setLinkedinStep(null); }
});
