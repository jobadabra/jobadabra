// The scheduled Gmail check runs only while Gmail is connected (lib/scheduled-mail.js); a connection that was lost is said once.
// Why (1 Jan 2027, seen in real use): with Gmail never connected the schedule still ran the check and notified "Gmail check not checked" each time, and its page said "run it again".
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {nextMailAt} from '../../../lib/schedule.js';
import {scheduledMail} from '../../../lib/scheduled-mail.js';
import {notConnectedHead} from '../../../renderer/run-status.js';

function rig() {
  const settings = {setupDone: true}, state = {connected: false, runs: 0, now: Date.parse('2027-01-01T04:05:00Z')};
  const storage = {settings: () => settings, saveSettings: patch => { Object.assign(settings, patch); }};
  const check = async () => { state.runs++; settings.lastMailAt = new Date(state.now).toISOString(); return {run: {}}; };
  return {settings, state, ask: () => scheduledMail({storage, check, connected: () => state.connected, now: () => state.now})};
}

test('never connected: nothing runs, the next time moves on, and what is read later is not shortened', async () => {
  const {settings, state, ask} = rig();
  assert.equal(await ask(), null);
  assert.equal(state.runs, 0);
  assert.equal(settings.lastMailAt, undefined);
  assert.ok(nextMailAt(settings, state.now) > state.now, 'not "due now" for ever');
});

test('connected: it runs; lost: it runs once to say so, then stays quiet until connected again', async () => {
  const {state, ask} = rig();
  state.connected = true;
  await ask();
  state.connected = false;
  await ask();
  await ask();
  await ask();
  assert.equal(state.runs, 2);
  state.connected = true;
  await ask();
  assert.equal(state.runs, 3);
});

test('an install that read mail before this mark existed is told once that the connection is gone', async () => {
  const {settings, state, ask} = rig();
  settings.lastMailOkAt = '2026-12-30T08:00:00Z';
  await ask();
  await ask();
  assert.equal(state.runs, 1);
});

test('a check of a Gmail that is not connected offers no Run again', () => {
  const run = {ok: true, off: true};
  assert.equal(notConnectedHead(run, false).noRerun, true);
  assert.equal(notConnectedHead(run, true).noRerun, undefined, 'connected since: running it again does help');
  assert.match(readFileSync(new URL('../../../renderer/pages/activity-result-top.js', import.meta.url), 'utf8'), /const alsoAgain = [^;]*!head\?\.noRerun/);
});
