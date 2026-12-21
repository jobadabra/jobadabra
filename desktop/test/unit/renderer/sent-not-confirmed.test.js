// Applying requires a receipt or explicit verification to count a job as Sent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const document = globalThis.document;
for (const id of ['pl-filling-count', 'pl-needs-count', 'pl-sent-count', 'ap-count', 'ss-grid', 'ss-empty', 'ap-now', 'ap-needs-sections', 'ap-sent', 'ap-stage-empty']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
const {paintApplying, pipelineCounts, unsureOf} = await import('../../../renderer/pages/applying-page.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const {pipelineStage} = await import('../../../renderer/pipeline-stage.js');
const {readyGroups} = await import('../../../renderer/ready-groups.js');

const pressed = (id, extra) => ({id, url: `https://jobs.example/${id}`, title: `Role ${id}`, company: `Co ${id}`, background: {mode: 'full', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, submittedAt: Date.parse('2026-12-21T16:58:00'), ...extra}});
const list = [pressed('moved', {afterPress: 'moved'}), pressed('form', {afterPress: 'form'}), pressed('unknown', {}), pressed('odd', {afterPress: 'other'})];
const stageOf = item => pipelineStage(item);

test('every unresolved press goes to Needs you even when the page moved or the form was previously ready', async () => {
  const {buttonOf} = await import('../../../renderer/next-step.js');
  const {turnAction} = await import('../../../renderer/pipeline-stage.js');
  const fromReady = list.map(item => ({...item, background: {...item.background, readyToSendAt: 5}}));
  for (const sessions of [list, fromReady]) {
    assert.deepEqual(unsureOf(sessions), sessions);
    for (const item of sessions) assert.equal(pipelineStage(item), 'needs');
    shared.allJobs = [];
    assert.deepEqual(pipelineCounts(sessions, stageOf), {filling: 0, needs: 4, sent: 0});
    const groups = readyGroups([], sessions);
    assert.deepEqual(groups.held, []);
    assert.deepEqual(groups.unsure.map(({session}) => session), sessions);
    assert.equal(buttonOf(turnAction(sessions[0])), 'Check submission');
  }
});

test('Sent stays empty until the job has an Applied record with the day it went out', () => {
  shared.allJobs = []; shared.applyingStage = 'sent';
  paintApplying(list, stageOf);
  const box = document.getElementById('ap-sent');
  assert.equal(box.hidden, true);
  assert.equal(document.getElementById('ap-stage-empty').hidden, false);
  shared.allJobs = [{url: list[0].url, title: list[0].title, stage: 'Applied', status: 'applied', applied_on: new Date().toISOString()}];
  paintApplying([], stageOf);
  assert.equal(box.hidden, false);
  assert.match(box.textContent, /Role moved/);
  assert.equal(document.getElementById('ap-stage-empty').hidden, true);
});

test('the drawer of a form still open after Send names what it asks, and draws no box (Codex on #5087)', async () => {
  const {sessionCard} = await import('../../../renderer/live-card.js');
  const form = pressed('form', {afterPress: 'form'});
  assert.equal(sessionCard(form, {asks: 2}).names, 2);
  assert.equal(sessionCard(form, {asks: 0}).names, undefined, 'nothing to name: the plain card');
  assert.equal(sessionCard(pressed('unknown'), {asks: 2}).names, undefined, 'an unknown outcome asks for verification without a field list');
});

test('the drawer of a refused application says it was not sent, spam only when the page said so (A88)', async () => {
  const {sessionCard} = await import('../../../renderer/live-card.js');
  const spam = sessionCard(pressed('s', {afterPress: 'spam'}), {}), other = sessionCard(pressed('r', {afterPress: 'refused'}), {});
  assert.equal(spam.title, 'The site did not accept this application');
  assert.equal(spam.note, 'It was not sent. The site flagged it as possible spam. Check the form, then press Send yourself.');
  assert.equal(other.note, 'It was not sent. Check the form, then press Send yourself.');
  assert.equal(spam.submit.on, false, 'the Send stays the person\'s own, on the page');
  const {liveButtons} = await import('../../../renderer/live-card.js');
  assert.deepEqual(liveButtons(spam).row, ['lookAtForm', 'wasNotSent'], 'never "was it sent?" under "It was not sent"');
});
