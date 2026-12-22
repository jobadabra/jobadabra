// A press that starts a task shows that task in the run panel from the first moment (owner, 22 Dec 2026: "clicking check gmail, open the bottom drawer, but with the preivous activity").
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import * as pick from '../../../renderer/run-pick.js';

const AT = Date.parse('2026-12-22T16:26:00Z'), iso = ms => new Date(ms).toISOString();
const insight = {id: 1, kind: 'insight', startedAt: iso(AT - 4 * 3600000), ok: true};
const oldMail = {id: 2, kind: 'mail', startedAt: iso(AT - 3600000), ok: true};
const mail = {id: AT + 200, ticket: 'q7', kind: 'mail', startedAt: iso(AT + 200)};
const token = () => pick.startingRun('mail', AT);

test('before the app has the run, the panel shows the task starting, never the older finished one', () => {
  const {run, keep} = pick.pickRun({runs: [insight, oldMail]}, token(), AT + 50);
  assert.deepEqual([run.kind, run.starting, run.live, run.step, keep], ['mail', true, true, 'Starting', token()]);
});

test('it is followed as running, as queued behind another task, and as finished, and the pick becomes its own id', () => {
  const running = pick.pickRun({running: mail, runs: [insight]}, token(), AT + 500);
  assert.deepEqual([running.run.live, running.keep], [true, String(mail.id)]);
  const queued = pick.pickRun({running: {id: 5, kind: 'search'}, queued: [{id: 'q7', kind: 'mail'}], runs: [oldMail]}, token(), AT + 500);
  assert.deepEqual([queued.run.waiting, queued.run.place, queued.keep], [true, 1, 'q7']);
  const done = pick.pickRun({runs: [{...mail, ok: true}, oldMail]}, token(), AT + 9000);
  assert.deepEqual([done.run.id, done.keep], [mail.id, String(mail.id)]);
});

test('a task that never appears gives the panel back after a minute', () => {
  const {run, keep} = pick.pickRun({runs: [insight]}, token(), AT + 61000);
  assert.deepEqual([run.id, keep], [insight.id, null]);
});

test('every press that starts a task follows it before asking the app, and a refused start is undone', () => {
  const source = name => fs.readFileSync(new URL(`../../../renderer/pages/${name}`, import.meta.url), 'utf8');
  const actions = source('actions.js'), command = actions.slice(actions.indexOf('export async function runCommand('), actions.indexOf('export async function init('));
  for (const call of ['window.pilot.command(', 'window.pilot.tailorTop(']) {
    const at = command.indexOf(call), before = command.lastIndexOf('followStart(', at);
    assert.ok(before >= 0 && before < at, `${call} is asked after the panel follows the task`);
    assert.ok(command.indexOf('undo();', at) > at, `${call}: a refused start is undone`);
  }
  assert.match(source('jobs.js'), /followStart\('search'\)/);
});
