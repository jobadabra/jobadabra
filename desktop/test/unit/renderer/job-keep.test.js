// Save and Dismiss of one job (pages/job-keep.js): offered on a New job, Save alone on a dismissed one, nothing while its Send is unconfirmed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {keepItems, wire} = await import('../../../renderer/pages/job-keep.js');
const job = {url: 'https://jobs.example.test/1', title: 'Engineer', status: 'unreviewed'};
const offered = (row, unsure = false) => {
  const said = [];
  wire({changed: (each, patch) => said.push(patch), rerender() {}, failed() {}, askWhy: () => said.push('why'), dropped() {}, workAt: () => ({atWork: null, unsure, open() {}})});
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
