// Save and Dismiss of one job (pages/job-keep.js): offered on a New job, Save alone on a dismissed one, nothing while its Send is unconfirmed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {canKeep} = await import('../../../renderer/job-row-model.js');
const {STAGES} = await import('../../../renderer/jobs-board-rules.js');
const {keepItems, wire} = await import('../../../renderer/pages/job-keep.js');
const job = {url: 'https://jobs.example.test/1', title: 'Engineer', status: 'unreviewed'};
const offered = (row, unsure = false) => {
  const said = [];
  wire({jobsChanged: (each, patch) => said.push(patch), rerender() {}, failed() {}, askWhy: () => said.push('why'), dropped() {}, workAt: () => ({atWork: null, unsure, open() {}})});
  const {save, dismiss} = keepItems(row);
  return {names: [save, dismiss].filter(Boolean).map(item => item.label), save, dismiss, said};
};

test('a New job can be saved or dismissed, a dismissed one saved again', async () => {
  globalThis.window.pilot.setStatus = async () => ({ok: true});
  const {names, dismiss, said} = offered(job);
  assert.deepEqual(names, ['Save', 'Dismiss']);
  await dismiss.run();
  assert.equal(said[0].status, 'dismissed');
  assert.deepEqual(offered({...job, status: 'dismissed'}).names, ['Save']);
  assert.deepEqual(offered(job, true).names, []);
});

test('the page offers them only for a job not applied to yet, at every stage, whether the row or the store says it', () => {
  const open = ['', 'Saved', 'Kit ready', 'Dismissed'], every = [...new Set([...open, 'Closed', ...STAGES])];
  assert.ok(every.length >= 14, every.join());
  for (const stage of every) {
    assert.equal(canKeep({...job, stage}), open.includes(stage), `the row says "${stage}"`);
    assert.equal(canKeep(job, {stage}), open.includes(stage), `the store says "${stage}", the row still New`);
  }
  assert.equal(canKeep(job, {stage: 'Saved', applied_on: '2026-09-25'}), false);
  assert.equal(canKeep({...job, status: 'applied'}), false);
  // Dismissed while it was being applied to: Closed in the store. Save is its way back, unless it was really sent.
  const closed = {...job, status: 'dismissed', stage: 'Closed'};
  assert.equal(canKeep(closed, {stage: 'Closed'}), true);
  assert.equal(canKeep(closed, {stage: 'Closed', applied_on: '2026-09-25'}), false);
  assert.deepEqual(offered(closed).names, ['Save']);
});
