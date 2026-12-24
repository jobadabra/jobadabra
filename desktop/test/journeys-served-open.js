// A journey scenario of Apply, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): our server fills a form, leaves one required question open, and the person answers it in the app.
// Why (A333, 24 Dec 2026, seen live): such a form came back with a count only; its row said Continue, the question was named nowhere, and an answer typed in the drawer had no field to go into.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../lib/kept-forms.js';
import {openOf} from '../lib/ready-handoff.js';
import {allStates} from '../lib/review.js';
import {tellServed} from '../lib/served-told.js';
import {liveButtons, sessionCard} from '../renderer/live-card.js';
import {nextStep} from '../renderer/next-step.js';

test('scenario: our server fills a form and leaves one question open: the row names it, the drawer asks it (Answer, then Continue), and the answer is typed by the next fill, not asked again', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journey-served-')); t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const JOB = 'https://jobs.example.test/apply', ASK = 'Are you willing to relocate?', kept = createKeptForms(dir, {now: () => Date.UTC(2026, 11, 24, 8)});
  const fields = [{id: 'name', type: 'text', label: 'Full name', value: 'Ada Example'}, {id: 'r1', name: 'relocate', type: 'radio', label: ASK, value: false}, {id: 'r2', name: 'relocate', type: 'radio', label: ASK, value: false}];
  const handoff = {url: JOB, snapshot: {fields, files: []}, night: {role: 'form', answers: [], open: [{label: ASK, kind: 'choice', options: ['Yes', 'No']}]}};
  assert.ok(kept.saveServed('journey-s1', JOB, handoff), 'the server\'s answers are kept here');
  const open = openOf(handoff.night, fields);
  kept.noteOpen('journey-s1', JOB, open);
  assert.equal(tellServed('journey-s1', open, {left: 1, filled: 1}), true, 'the form states the window reads take them (lib/served-told.js)');
  const form = allStates().find(state => state.id === 'journey-s1');
  const item = {id: 'journey-s1', url: JOB, background: {mode: 'fill', state: 'needs_user_handoff', reason: 'server_needs_you', manualOverride: true, kept: true, server: {why: 'answer', left: 1, saved: true}}};   // words-ok: our own hand-off reason id
  assert.deepEqual(nextStep(item, {form, closed: true}).map((part, at) => (at ? part.question : part)), ['AnswerNamed', ASK], 'the row');
  assert.deepEqual(liveButtons(sessionCard(item, {asks: 1, open: 1, left: 1, closed: true})).row, ['answerHere'], 'the drawer, before the answer');
  assert.equal(kept.answerMine('journey-s1', ASK, 'Yes'), true, 'the answer has a field to go into');
  assert.equal(nextStep(item, {form, closed: true, drafts: {[ASK]: 'Yes'}})[0], 'Continue');
  assert.deepEqual(liveButtons(sessionCard(item, {asks: 1, open: 0, left: 0, closed: true})).row, ['continueFilling'], 'the drawer, after it');
  const again = kept.answersFor(`${JOB}#jobpilotto-fill=journey-s1`, [{field: 'relocate', label: ASK}], JOB);
  assert.deepEqual(again.answers.map(each => [each.field, each.value, each.mine]), [['relocate', 'Yes', true]], 'the next fill types it as theirs');
});
