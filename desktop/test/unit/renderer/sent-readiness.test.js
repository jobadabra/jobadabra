// A sent job has nothing left to check (A184, owner, 22 Dec 2026: "if a form was succesffullly sent. APply readiness shuold say so. Mean it was ready..."). Which job counts as sent, and no form read for one.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {wasSent} from '../../../renderer/open-to-apply.js';
import {sentOf} from '../../../renderer/apply-readiness-view.js';
import {createReadiness} from '../../../lib/apply-readiness.js';

test('sent means applied or further; an application under way, "Was it sent?", saved and dismissed jobs are not', () => {
  for (const stage of ['Applied', 'Confirmed', 'Interview', 'Rejected', 'Offer']) assert.equal(wasSent({stage, status: 'applied'}), true, stage);
  assert.equal(wasSent({status: 'applied'}), true, 'marked Applied by hand, no stage yet');
  assert.equal(wasSent({stage: 'Closed', status: 'dismissed', applied_on: '2026-12-01'}), true, 'closed after it was sent');
  for (const job of [{stage: 'Applying', status: 'applied'}, {stage: 'Saved', status: 'saved'}, {stage: 'Kit ready', status: 'saved'}, {stage: 'Recruiter lead', status: 'saved'}, {stage: 'Dismissed', status: 'dismissed'}, {status: 'unreviewed'}, {}]) assert.equal(wasSent(job), false, JSON.stringify(job));
  assert.equal(wasSent({status: 'saved'}, {stage: 'Applied', applied_on: '2026-12-21'}), true, 'the job page knows before the list is read again');
});

test('the drawer says it was filled and sent only where the form was seen at sending; else only that it was sent, with its date', () => {
  const job = {stage: 'Applied', status: 'applied', applied_on: '2026-12-21'};
  assert.match(sentOf(job, null, {captured: 'Form', when: '21 Dec'}).title, /filled and sent on 21 Dec/);
  for (const submitted of [null, {captured: 'Kit draft', when: '21 Dec'}, {captured: 'None', when: '21 Dec'}]) {
    const {title} = sentOf(job, null, submitted);
    assert.match(title, /^Sent on 21 Dec/);
    assert.doesNotMatch(title, /filled/);
  }
  assert.equal(sentOf({stage: 'Applied', status: 'applied'}, null, null).title, 'Sent', 'no date, no invented one');
  assert.equal(sentOf({stage: 'Applying', status: 'applied'}, null, null), null);
});

test('no form check starts for a sent job: no browser read, no kit, nothing stored', async () => {
  for (const [record, sent] of [[{id: 'r1', stage: 'Applied'}, true], [{id: 'r1', stage: 'Interview'}, true], [{id: 'r1', stage: 'Closed', applied_on: '2026-12-01'}, true], [{id: 'r1', stage: 'Applying'}, false], [{id: 'r1', stage: 'Saved'}, false]]) {
    const calls = {kit: 0, read: 0, update: 0};
    const readiness = createReadiness({storage: {settings: () => ({})}, prepareKit: async () => { calls.kit += 1; return {ok: true}; },
      readForm: async () => { calls.read += 1; return null; },
      call: async (_, entity, method) => { if (method === 'get') return record; calls.update += 1; return record; }});
    await readiness.checkOne({url: 'https://jobs.example/a', code: 'ab12', title: 'SRE', kit: false, posted_at: ''}, {form: true});
    assert.deepEqual(calls, sent ? {kit: 0, read: 0, update: 0} : {kit: 1, read: 1, update: 0}, record.stage);
  }
});

test('a sent job\'s kit can still be drafted again, and the caller gets it: only the form is left alone', async () => {
  let read = 0;
  const readiness = createReadiness({storage: {settings: () => ({})}, prepareKit: async () => ({ok: true}), readForm: async () => { read += 1; return null; },
    call: async () => ({id: 'r1', stage: 'Applied'})});
  const done = await readiness.applyReadiness({url: 'https://jobs.example/a', code: 'ab12', title: 'SRE', kit: false, posted_at: ''}, {notices: 'all'});
  assert.deepEqual([done.kit, done.check, done.sent, read], [{ok: true}, null, true, 0]);
});
