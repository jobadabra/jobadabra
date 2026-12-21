// Guard: data — the pass that finds the applications cancelled before the update (lib/old-cancels.js) hides only jobs the person cancelled, and runs once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {markOldCancels} from '../../../lib/old-cancels.js';
import {appliedAgain} from '../../../lib/scheduled-apply.js';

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

test('a job applied to again since is left alone: an open application, one started and ended before the pass, and one started while it reads', async () => {
  const storage = world({taken: ['https://a.example/open', 'https://a.example/ended', 'https://a.example/during', 'https://a.example/old']});
  const began = url => appliedAgain(storage, {id: 'x', kind: 'form', url});
  began('https://a.example/ended');
  assert.deepEqual(storage.settings().scheduledApply.startedSince, ['https://a.example/ended']);
  const read = async url => { if (url.endsWith('during')) began(url); return RUNS.a; };
  assert.equal(await markOldCancels(storage, {read, byUrl: url => url.endsWith('open'), log: () => {}}), 1);
  assert.deepEqual([storage.settings().scheduledApply.cancelled, 'startedSince' in storage.settings().scheduledApply], [['https://a.example/old'], false]);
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
