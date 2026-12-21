// Proves that a matched employer receipt ends submission prompts while the Applied write is pending.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
window.pilot.state = async () => ({settings: {}});
const {judgeConfirmation} = await import('../../../lib/server-pages.js');
const {liveButtons, sessionCard} = await import('../../../renderer/live-card.js');
const {paintApplying, pipelineCounts} = await import('../../../renderer/pages/applying-page.js');
const {pipelineStage} = await import('../../../renderer/pipeline-stage.js');
const {readyCount, readyGroups} = await import('../../../renderer/ready-groups.js');
const {shared} = await import('../../../renderer/pages/shared.js');

for (const id of ['pl-filling-count', 'pl-needs-count', 'pl-sent-count', 'ap-count', 'ss-grid', 'ss-empty', 'ap-now', 'ap-needs-sections', 'ap-sent', 'ap-stage-empty']) {
  const node = document.createElement('div');
  node.id = id;
  document.body.append(node);
}

test('the receipt removes Send and counts in Sent before the delayed Applied write finishes', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-12-21T12:00:00Z')});
  const url = 'https://jobs.example.test/platform';
  const item = {id: 'fictional', url, title: 'Platform Engineer', company: 'Fable Systems', kind: 'form', status: 'done',
    background: {mode: 'fill', state: 'ready_for_review', readyToSendAt: 1}};
  const jobs = [{url, title: item.title, stage: 'Applying'}];
  shared.allJobs = jobs;
  const write = Promise.withResolvers(), began = Promise.withResolvers();
  const confirming = judgeConfirmation({}, {job: url, background: {session: item.id}}, {
    client: null,
    judge: async () => ({confirmation: true, host: 'jobs.example.test', path: '/thanks'}),
    background: {outcome: async () => { item.background.state = 'receipt_confirmed'; return {ok: true}; }},
    mark: async () => { began.resolve(); return write.promise; },
  });
  await began.promise;
  try {
    const card = sessionCard(item, {facts: {left: []}});
    assert.equal(card.title, 'Submission confirmed');
    assert.deepEqual(liveButtons(card), {row: [], menu: []});
    assert.equal(readyCount(readyGroups(jobs, [item])), 0);
    assert.equal(pipelineCounts([item], pipelineStage).sent, 1);
    shared.applyingStage = 'sent';
    paintApplying([item], {stageOf: pipelineStage});
    assert.match(document.getElementById('ap-sent').textContent, /Platform Engineer.*Saving to Sent/);
    Object.assign(jobs[0], {url: url + '/', status: 'applied', stage: 'Applied', applied_on: '2026-12-21'});
    assert.equal(pipelineCounts([item], pipelineStage).sent, 1, 'the stored row replaces the pending receipt');
  } finally {
    write.resolve({ok: true});
    await confirming;
  }
});

test('a failed Applied write leaves the confirmed receipt visible and Send unavailable', async () => {
  const url = 'https://jobs.example.test/platform';
  const item = {id: 'fictional', url, background: {mode: 'fill', state: 'receipt_confirmed', readyToSendAt: 1, unsurePress: true}};
  const notices = [];
  const result = await judgeConfirmation({}, {job: url, background: {session: item.id}}, {
    client: null,
    judge: async () => ({confirmation: true, host: 'jobs.example.test', path: '/thanks'}),
    background: {outcome: async () => ({ok: true})},
    mark: async () => ({ok: false, error: 'Storage is unavailable'}),
    sessions: {record: id => id === item.id ? item : null, report: (id, notice) => notices.push({id, ...notice})},
  });
  assert.equal(result.error, 'Storage is unavailable');
  assert.equal(notices[0].id, item.id);
  const card = sessionCard(item);
  assert.equal(card.title, 'Submission confirmed');
  assert.match(card.note, /could not update Sent/i);
  assert.deepEqual(liveButtons(card), {row: [], menu: []});
  assert.equal(readyCount(readyGroups([], [item])), 0);
});
