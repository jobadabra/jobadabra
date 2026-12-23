// Every run is named by what it does: a kind with no name of its own was shown as "Telegram action", with another task's log lines under it.
// Owner, 13 Dec 2026, on a Re-score of one job: "what is this action about? 'Telegram action' is very confusing" (its only log line was "Moved to Notion: runs from this Mac.").
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {streak} from '../../../lib/few-jobs.js';
import {taskName} from '../../../lib/pipeline-lines.js';
import {MODE} from '../../../lib/run-history.js';
import {KIND as KIND_OF_MODE, fromRecord, fromRow} from '../../../lib/run-rows.js';

const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the pages' timers must not hold the test open
install();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) { node = doc.createElement('div'); node.id = id; doc.body.append(node); }
  return node;
};
globalThis.window.dispatchEvent = () => true;
globalThis.Event ??= class { constructor(type) { this.type = type; } };
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});
const {renderActivity} = await import('../../../renderer/pages/activity-render.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const {KIND, rowWords} = await import('../../../renderer/pages/activity-basics.js');
const {logOf, quietNews} = await import('../../../renderer/live-log.js');

const START = '2026-12-13T15:58:00.000Z', at = minutes => Date.parse(START) + minutes * 60000;
const row = (mode, edited = 0) => ({id: '435b1a9c-bb8a-8105-82aa-e6e2f1ef88eb', url: 'https://notion.example/run', last_edited_time: new Date(at(edited)).toISOString(),
  properties: {Started: {date: {start: START}}, Mode: {select: {name: mode}}, Status: {select: {name: 'Running'}}, Trigger: {select: {name: 'Mac (you)'}}}});

test('a Re-score is a Re-score in both stores, never a Telegram action, Find jobs or Today\'s list', () => {
  assert.equal(fromRow(row('rescore'), at(5)).kind, 'rescore');
  assert.equal(fromRecord({id: 'r1', started_at: START, mode: 'rescore', status: 'Running', stats: {}}, at(5)).kind, 'rescore');
  assert.equal(KIND.rescore.name, 'Re-score');
  assert.equal(taskName('rescore'), 'Re-score');
  assert.equal(MODE.rescore, 'rescore', 'a run copied to the store later keeps its mode');
  assert.match(fs.readFileSync(new URL('../../../lib/pipeline-tasks.js', import.meta.url), 'utf8'), /export function rescoreJob[^]{0,80}tracked\(storage, 'rescore'/);
});

test('every mode the engine writes a row for has a name of its own; an unknown one (a newer app\'s) is a task, not Telegram\'s', () => {
  const engine = fs.readFileSync(new URL('../../../../src/notion/cron_runs.py', import.meta.url), 'utf8');
  const modes = [.../^LOGGED_MODES = \{(.+)\}/m.exec(engine)[1].matchAll(/'(\w+)'/g)].map(found => found[1]);
  assert.ok(modes.length > 10);
  for (const mode of modes) assert.ok(KIND[KIND_OF_MODE[mode]], `${mode} has no name`);
  assert.equal(KIND[fromRow(row('from-a-newer-app'), at(1)).kind].name, 'Background task');
});

test('a Re-score looks for no jobs, so it never says "Few new jobs"', () => {
  const done = {id: 2, ok: true, new: 0, endedAt: START};
  assert.equal(streak([{...done, kind: 'rescore', rescoreJob: true}]), null);
  assert.equal(streak([{...done, kind: 'search', rescore: true}]), null, 'nor the one of every old score');
  assert.deepEqual(streak([{...done, kind: 'search'}]), {runId: 2, counts: [0]});
});

test('a run that this app does not run shows its own lines only, never this window\'s', () => {
  const windowLines = ['Moved to Notion: runs from this Mac.'];
  assert.deepEqual(logOf(fromRow(row('rescore'), at(5)), windowLines), []);
  assert.deepEqual(logOf({live: true, kind: 'search', log: ['one']}, ['one', 'two']), ['one', 'two'], 'this app\'s own task streams');
  assert.deepEqual(logOf({live: true, kind: 'search', log: ['one']}, []), ['one'], 'after a reload the app\'s copy');
  assert.deepEqual(logOf({live: true, where: 'github', log: ['step']}, windowLines), ['step']);
});

test('a running row with no news for 10 minutes says since when; a fresh one and this app\'s own task do not', () => {
  const quiet = fromRow(row('rescore', 2), at(15));
  assert.equal(quiet.live, true);
  assert.equal(quietNews(quiet, at(15)), new Date(at(2)).toISOString());
  assert.equal(quietNews(fromRow(row('rescore', 2), at(9)), at(9)), null, 'the engine writes every 5 minutes: one missed write is no news');
  assert.equal(quietNews({live: true, startedAt: START, log: []}, at(60)), null, 'this app\'s own task has its watchdog');
  assert.equal(fromRow(row('rescore', 2), at(40)).live, undefined, 'after 30 minutes it is no longer running');
});

test('the owner\'s panel: a Re-score of another copy, silent for 15 minutes, beside a start-up line of this window', () => {
  for (const id of ['activity-warnings', 'activity-warnings-progress']) for (const name of ['ap-warn-icon', 'bar']) {
    const part = doc.createElement('span'); part.className = name; part.firstElementChild = doc.createElement('i'); doc.getElementById(id).append(part);
  }
  const quarter = Date.now() - 15 * 60000, running = {...fromRow(row('rescore')), live: true, startedAt: new Date(quarter).toISOString(), heardAt: new Date(quarter).toISOString(), step: 'Running'};   // clock: relative to now, as the panel reads it
  Object.assign(shared, {state: {settings: {}}, allJobs: [], logLines: ['Moved to Notion: runs from this Mac.'], selectedRun: null});
  doc.getElementById('activity-panel').hidden = true;   // the bar leaves out the run an open panel shows
  renderActivity({runs: [], queued: [], running, nextSearchAt: null, nextMailAt: null});
  assert.equal(doc.getElementById('activity-selected').textContent, 'Re-score');
  assert.match(doc.getElementById('activity-title').textContent, /Re-score/);
  assert.doesNotMatch(doc.getElementById('log').textContent, /Moved to Notion/);
  assert.match(doc.getElementById('activity-warnings-summary').textContent, /^No news since .+This app is not running it/);
});

test('a row in Run history says what came of the run first, then the task; a status is never said twice', () => {
  const ran = {trigger: 'schedule', where: 'mac', startedAt: START, endedAt: START};
  assert.deepEqual(rowWords({...ran, kind: 'prepare', ok: true, summary: 'Acme Robotics — Platform Engineer'}),
    {what: 'Acme Robotics — Platform Engineer', task: KIND.prepare.name, where: ''});
  assert.equal(rowWords({...ran, kind: 'mail', where: 'cloud', ok: true, summary: 'x', updates: ['one']}).where, 'our servers');
  assert.match(rowWords({...ran, kind: 'search', ok: false, stopped: 'you'}).what, /^What it saved is kept/, 'its pill says "Stopped by you"');
  assert.match(rowWords({...ran, kind: 'search', ok: false, interrupted: true}).what, /^Jobadabra was closed/);
  assert.equal(rowWords({kind: 'mail', live: true, step: ''}).task, KIND.mail.name);
});
