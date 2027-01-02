// The outcome tag on a Jobs row: what will happen to the job, from its last check and its automation limit (owner, 19 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rowChipOf} from '../../../renderer/apply-triage-pick.js';
import {jobOutcome, sessionOutcome} from '../../../renderer/outcome-tag.js';

const clean = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true, simple: true, why: ''};
const line = (read, job) => { const tag = rowChipOf(read, job); return tag && [tag.label, tag.short ?? tag.detail].filter(Boolean).join(' · '); };

test('no tag before a check, and none when the form could not be opened', () => {
  assert.equal(rowChipOf(null, null), null);
  assert.equal(rowChipOf({unreadable: true, why: 'noBrowser'}, null), null);
});

test('a checked job says what will happen, never a mode name', () => {
  assert.equal(line(clean), 'Can send itself');
  assert.equal(line({...clean, simple: false, captcha: true, why: 'captcha'}), 'Waits for your Submit · captcha');
  assert.equal(line({...clean, simple: false, login: true}), 'Waits for your Submit · sign-in');
  assert.match(line({...clean, simple: false, why: 'steps'}), /^In your Chrome/);
});

test('a job kept at Background waits for the person even when its newest check is clean', () => {
  assert.equal(jobOutcome(clean, {maxAutomation: 'background'}).mode, 'fill');
  assert.equal(line(clean, {maxAutomation: 'background'}).split(' · ')[0], 'Waits for your Submit');
});

test('a posting that is gone, a page not read and a job not eligible keep their own words', () => {
  assert.equal(rowChipOf({unreadable: true, why: 'posting_gone'}, null).label, 'Not open any more');
  assert.equal(rowChipOf({unreadable: true, why: 'timeout'}, null).label, "Couldn't read");
  assert.equal(jobOutcome({...clean, eligible: false}), null);
});

test('a session never says it sends itself once it was handed over or limited', () => {
  for (const background of [{mode: 'auto', state: 'needs_user_handoff'}, {mode: 'auto', state: 'manual_submit_required'}, {mode: 'auto', state: 'queued', maxAutomation: 'background'}]) {
    assert.equal(sessionOutcome({background}).mode, 'fill', JSON.stringify(background));
  }
  assert.equal(sessionOutcome({background: {mode: 'auto', state: 'filling'}}).mode, 'auto');
});

test('in Standard the tag says what the button says: the form opens in the person\'s Chrome', () => {
  const captcha = {...clean, simple: false, captcha: true, why: 'captcha'};
  assert.equal(rowChipOf(captcha, null, 'check').label, 'In your Chrome');
  assert.equal(rowChipOf(captcha, null, 'fill').label, 'Waits for your Submit');
});
