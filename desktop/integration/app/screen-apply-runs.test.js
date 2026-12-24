/* global document, window */
// An ended Apply batch and a scheduled Apply run open in Recent activity's panel in the real window (owner, 23 Dec 2026): their jobs, how each ended, and one next step. Layer 2.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = Date.now();   // clock: relative to now, the list groups runs by day
const iso = minutes => new Date(NOW - minutes * 60000).toISOString();
const run = (id, kind, minutes, more) => ({id: NOW - id, kind, where: 'mac', ok: true, startedAt: iso(minutes + 2), endedAt: iso(minutes), ...more});
const job = (n, more) => ({title: `Role ${n}`, company: `Example ${n}`, url: `https://jobs.example.test/${n}`, ...more});
const RUNS = [run(1, 'applyBatch', 5, {trigger: 'you', batch: {asked: 3, jobs: [job(1, {status: 'started'}), job(2, {status: 'started'}), job(3, {status: 'ineligible', reason: 'Needs a permit'})]}}),
  run(2, 'applyForMe', 30, {trigger: 'schedule', tally: {unsure: 0, ready: 0, sent: 1, auto: 0, needs: 3}, jobs: [job(4, {group: 'sent'}), job(5, {group: 'needs'})]}),
  run(3, 'applyForMe', 60, {trigger: 'schedule', tally: {unsure: 0, ready: 0, sent: 2, auto: 0, needs: 0}})];
let seen;

before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({files: {'runs.json': RUNS}, timeout: 180000, script: async kit => {
    const $ = id => document.getElementById(id);
    const panel = () => ({name: $('activity-selected').textContent, title: $('activity-warnings-title').textContent, summary: $('activity-warnings-summary').textContent, line: $('activity-next-line').textContent,
      act: $('activity-warnings-fix').hidden ? '' : $('activity-warnings-fix').textContent, card: !$('activity-card').hidden,
      rows: [...document.querySelectorAll('#activity-card .apply-run-jobs > li')].map(row => [row.querySelector('b').textContent, row.querySelector('.ui-pill').textContent]), more: $('activity-card').querySelector('p')?.textContent || ''});
    const out = {};
    await kit.until(() => window.__activity && $('activity-title').textContent.includes('applications started'), 'the batch on the bar');
    out.bar = $('activity-title').textContent;
    $('activity-story').click();
    await kit.until(() => document.querySelector('#activity-card .apply-run-jobs'), 'the batch in the panel');
    out.batch = panel();
    const {shared} = await import('./pages/shared.js'), {renderActivity, lastActivity} = await import('./pages/activity-render.js');
    const pick = id => { shared.selectedRun = id; renderActivity(lastActivity); return panel(); };
    const ids = lastActivity.runs.filter(each => each.kind === 'applyForMe').map(each => each.id);
    out.scheduled = pick(ids[0]);
    out.older = pick(ids[1]);
    $('activity-warnings-fix').click();
    out.closed = $('activity-panel').hidden;
    out.view = document.querySelector('.view:not([hidden])')?.dataset.view;
    return out;
  }}).result;
});

test('a batch opens on its result: each job, how it ended, and Open Applying', live, async () => {
  const {bar, batch} = await seen;
  assert.equal(bar, '2 of 3 applications started');
  assert.deepEqual([batch.name, batch.title, batch.act, batch.line], ['Apply to jobs', bar, 'Open Applying', 'Next: follow them in Applying.']);
  assert.deepEqual(batch.rows, [['Role 1', 'Started'], ['Role 2', 'Started'], ['Role 3', 'Not eligible']]);
});

test('a scheduled run opens in the panel with its jobs by name; an older one, saved without names, keeps its counts', live, async () => {
  const {scheduled, older} = await seen;
  assert.deepEqual([scheduled.rows, scheduled.more, scheduled.act], [[['Role 4', 'Sent'], ['Role 5', 'Needs you']], 'And 2 more in Applying.', 'See them in Applying']);
  assert.deepEqual([older.card, older.rows, older.act], [false, [], 'See them in Applying']);
  assert.match(older.title, /^2 applications/);
});

test('its button closes the panel and opens Applying', live, async () => {
  const {closed, view} = await seen;
  assert.deepEqual([closed, view], [true, 'sessions']);
});
