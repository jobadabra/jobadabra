// A Send whose page moved on with no error and no form is drawn in Sent as "Not confirmed yet" (A63/A65, owner via coordinator 27, 21 Dec 2026); one that is unknown or still open is not.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const document = globalThis.document;
for (const id of ['pl-filling-count', 'pl-needs-count', 'pl-sent-count', 'ap-count', 'ss-grid', 'ss-empty', 'ap-now', 'ap-needs-sections', 'ap-sent', 'ap-stage-empty']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
const {paintApplying, pipelineCounts, movedOf, unsureOf} = await import('../../../renderer/pages/applying-page.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const {pipelineStage} = await import('../../../renderer/pipeline-stage.js');
const {readyGroups} = await import('../../../renderer/ready-groups.js');

const pressed = (id, extra) => ({id, url: `https://jobs.example/${id}`, title: `Role ${id}`, company: `Co ${id}`, background: {mode: 'full', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, submittedAt: Date.parse('2026-12-21T16:58:00'), ...extra}});
const list = [pressed('moved', {afterPress: 'moved'}), pressed('form', {afterPress: 'form'}), pressed('unknown', {}), pressed('odd', {afterPress: 'other'})];
const words = {titleOf: item => item.title, companyOf: item => item.company, stageOf: item => pipelineStage(item)};

test('only a page that moved on goes to Sent; a form still open and an unknown outcome stay in Needs you', () => {
  assert.deepEqual(movedOf(list).map(item => item.id), ['moved']);
  assert.deepEqual(unsureOf(list).map(item => item.id), ['form', 'unknown', 'odd']);
  assert.equal(pipelineStage(list[0]), 'sent');
  for (const item of list.slice(1)) assert.equal(pipelineStage(item), 'needs');
  shared.allJobs = [];
  assert.deepEqual(pipelineCounts(list, words.stageOf), {filling: 0, needs: 3, sent: 1});
  assert.equal(readyGroups([], list.map(item => ({...item, background: {...item.background, readyToSendAt: 5}}))).held.some(({session}) => session.id === 'moved'), false, 'not on Ready to send either');
});

test('a form still open after a Send from Ready to send is a Needs you row, not a Ready one (Codex on #5087)', () => {
  const fromReady = pressed('form', {afterPress: 'form', readyToSendAt: 5});
  assert.deepEqual(unsureOf([fromReady]).map(item => item.id), ['form']);
  assert.equal(pipelineStage(fromReady), 'needs');
  assert.equal(readyGroups([], [fromReady]).held.length, 0, 'not on Ready to send');
  const unknown = pressed('unknown', {readyToSendAt: 5});
  assert.equal(readyGroups([], [unknown]).held.length, 0, 'nor one whose result is unknown (A103)');
  assert.deepEqual([pipelineStage(unknown), unsureOf([unknown]).length], ['needs', 1]);
});

test('the Sent tab shows the row with "Not confirmed yet" and "It wasn\'t sent", and no empty box beside it', () => {
  shared.allJobs = []; shared.applyingStage = 'sent';
  paintApplying(list, words);
  const box = document.getElementById('ap-sent');
  assert.equal(box.hidden, false);
  assert.match(box.textContent, /Role moved/);
  assert.match(box.textContent, /Not confirmed yet/);
  assert.match(box.textContent, /Send pressed.*(21 Dec|Dec 21)/);
  assert.doesNotMatch(box.textContent, /Role form|Role unknown/);
  assert.equal(document.getElementById('ap-stage-empty').hidden, true, '"Nothing sent this week" is gone while a row stands there');
  assert.deepEqual([...box.querySelectorAll('button')].map(button => button.textContent).filter(text => /sent/i.test(text)), ["It wasn’t sent"]);
  paintApplying(list.slice(1), words);
  assert.equal(document.getElementById('ap-stage-empty').hidden, false, 'without it the empty page is back');
});

test('the drawer of a form still open after Send names what it asks, and draws no box (Codex on #5087)', async () => {
  const {sessionCard} = await import('../../../renderer/live-card.js');
  const form = pressed('form', {afterPress: 'form'});
  assert.equal(sessionCard(form, {asks: 2}).names, 2);
  assert.equal(sessionCard(form, {asks: 0}).names, undefined, 'nothing to name: the plain card');
  assert.equal(sessionCard(pressed('unknown'), {asks: 2}).names, undefined, 'an unknown outcome asks "Was this sent?", no list');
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

test('a sent job with a recorded confirmation says so; "Waiting for a reply" is only for one with nothing yet (A183)', t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.UTC(2026, 11, 22, 12)});
  const today = '2026-12-22';
  const job = (title, stage) => ({url: `https://jobs.example/${title}`, title, company: 'Acme', stage, status: 'applied', applied_on: today});
  shared.allJobs = [job('Confirmed', 'Confirmation received'), job('Quiet', 'Applied')];
  shared.applyingStage = 'sent';
  paintApplying([], words);
  const text = title => [...document.getElementById('ap-sent').querySelectorAll('.review-item')].map(row => row.textContent).find(row => row.includes(title)) || '';
  assert.match(text('Confirmed'), /Confirmation received/);
  assert.doesNotMatch(text('Confirmed'), /Waiting for a reply/);
  assert.match(text('Quiet'), /Waiting for a reply/);
  shared.allJobs = [];
});
