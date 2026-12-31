// Guard: without it an app that has just started could send an empty copy over a full one, or run the engine for every look (lib/phone-lists-read.js). Every name is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {phoneListsFrom} from '../../../lib/phone-lists-read.js';

test('nothing until the jobs and the window\'s rows are known; the postings are read once for the same jobs', async () => {
  let jobs, runs = 0;
  const storage = {settings: () => ({})}, from = phoneListsFrom(storage, {read: name => (name === 'jobs' ? jobs && {jobs} : {focus: {items: []}}), run: async args => { runs += 1; return {code: 0, stdout: `a log line\n${JSON.stringify({ok: true, texts: {[args[2]]: 'You run the desk.'}})}`}; }});
  assert.equal(await from.lists(), null); jobs = [{code: 'c1', status: 'saved', title: 'Clerk', company: 'Practice Co', url: 'https://jobs.example/1'}]; assert.equal(await from.lists(), null);
  from.applying([]); const lists = await from.lists(); await from.lists();
  assert.deepEqual([lists.jobs[0].about, lists.applying, runs], ['You run the desk.', [], 1]);
});
test('an engine that fails leaves the texts out, not the copy', async () => {
  const from = phoneListsFrom({settings: () => ({})}, {read: () => ({jobs: [{code: 'c1', status: 'saved', title: 'Clerk'}]}), run: async () => { throw new Error('busy'); }});
  from.applying([]); assert.equal((await from.lists()).jobs[0].about, '');
});

test('for the store, the copy and its Applying rows are one snapshot, also when Applying changes during the engine read', async () => {
  let from;
  from = phoneListsFrom({settings: () => ({})}, {read: name => (name === 'jobs' ? {jobs: [{code: 'c1', status: 'saved', title: 'Clerk'}]} : {focus: {items: []}}),
    run: async () => { from.applying([{title: 'B', stage: 'needs'}]); return {code: 1, stdout: ''}; }});
  from.applying([{title: 'A', stage: 'ready'}, {title: 'B', stage: 'needs'}]);
  const held = await from.forStore();
  assert.deepEqual([held.applying.map(row => row.title), held.copy.applying.length], [['A', 'B'], 2]);
});
