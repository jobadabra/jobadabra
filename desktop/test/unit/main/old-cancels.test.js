// Guard: data — the pass that finds the applications cancelled before the update (lib/old-cancels.js) hides only jobs the person cancelled, and runs once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {markOldCancels} from '../../../lib/old-cancels.js';

const world = scheduledApply => { let settings = {scheduledApply}; return {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }}; };
const RUNS = {a: {state: 'needs_user_handoff', reason: 'cancelled'}, b: {state: 'needs_user_handoff', reason: 'app_closed'}, c: null, d: {state: 'submitted'}};
const none = () => Object.assign(new Error('no record'), {code: 'no_application'});

test('only a run whose stored reason is the person\'s Cancel is marked; a job a schedule started, one with no run and one with no record stay; then never read again', async () => {
  const storage = world({taken: ['a', 'b', 'c', 'd', 'gone'], apply: {since: 'kept'}}), asked = [];
  const read = async url => { asked.push(url); if (url === 'gone') throw none(); if (url === 'b') storage.saveSettings({scheduledApply: {...storage.settings().scheduledApply, cancelled: ['new']}}); return RUNS[url]; };
  assert.equal(await markOldCancels(storage, {read, log: () => {}}), 1);
  assert.deepEqual(storage.settings().scheduledApply, {taken: ['a', 'b', 'c', 'd', 'gone'], apply: {since: 'kept'}, cancelled: ['a', 'new'], cancelsRead: true}, 'a cancel made meanwhile is kept');
  assert.equal(await markOldCancels(storage, {read, log: () => {}}), 0);
  assert.equal(asked.length, 5, 'once per install');
});

test('a store that cannot be read marks what it could and is asked again at the next start', async () => {
  const storage = world({taken: ['a', 'b']});
  let down = true;
  const read = async url => { if (url === 'b' && down) throw new Error('database is locked'); return RUNS.a; };
  assert.equal(await markOldCancels(storage, {read, log: () => {}}), 1);
  assert.equal(storage.settings().scheduledApply.cancelsRead, false);
  down = false;
  assert.equal(await markOldCancels(storage, {read, log: () => {}}), 1);
  assert.deepEqual(storage.settings().scheduledApply.cancelled.sort(), ['a', 'b']);
});
