// Use edits one employer field and keeps a reusable answer only after the same form confirms it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerSessionHandlers} from '../lib/session-handlers.js';
import * as review from '../lib/review.js';
import * as terminals from '../lib/terminals.js';
import {remember} from '../lib/questions.js';
import {closedQuestions, liveButtons, liveCard} from '../renderer/live-card.js';

test('scenario: Use on rejected pay does not teach Profile, and confirmed pay stays with this job', async () => {
  review._reset();
  terminals._reset();
  const id = 'use-pay', url = 'https://jobs.example.test/roles/4', label = 'What are your salary expectations?';
  terminals.startForm({id, url, company: 'Fictional Studio'});
  const handlers = new Map(), kept = [];
  registerSessionHandlers({ipcMain: {handle: (name, run) => handlers.set(name, run)}, appLog() {}, review,
    learnUse: {remember: async () => ({[label]: false}), save: async payload => { kept.push(payload); return {ok: true, count: 0}; }}});
  const form = {url, session: id, tab: 4, boot: 'use-case', total: 2, left: 1, pending: [label]};
  const use = value => handlers.get('sessionFillField')({}, id, label, value);

  const rejected = use('EUR 92000 per year');
  const [{fill: first}] = review.report([terminals.get(id)], form).commands;
  assert.deepEqual(kept, []);
  review.report([terminals.get(id)], {...form, fillResults: [{request: first.request, ok: false}]});
  assert.deepEqual(await rejected, {ok: false}, 'a rejection cannot become a manual-queue save');
  assert.deepEqual(kept, []);

  const accepted = use('92000');
  const [{fill: next}] = review.report([terminals.get(id)], form).commands;
  assert.notEqual(first.request, next.request);
  review.report([terminals.get(id)], {...form, left: 0, pending: [], fillResults: [{request: next.request, ok: true}]});
  assert.deepEqual(await accepted, {ok: true, remembered: false});
  assert.deepEqual(kept.map(({job, items}) => [job, items[0].remember]), [[url, false]]);
});

test('scenario: a closed human check offers recovery without keeping a challenge answer', async () => {
  review._reset();
  terminals._reset();
  const id = 'closed-check', url = 'https://jobs.example.test/roles/5', label = 'Confirm you are not a robot';
  terminals.startForm({id, url, company: 'Fictional Studio'});
  review.report([terminals.get(id)], {url, session: id, tab: 5, boot: 'closed-case', total: 2, left: 2,
    pending: [label, 'Notice period']});
  const state = review.allStates().find(item => item.id === id);
  const questions = closedQuestions(state);
  assert.deepEqual(questions, ['Notice period']);
  const background = {state: 'manual_submit_required', reason: 'captcha_runtime'};
  const held = liveCard(background, null, {asks: questions.length});
  assert.equal(held.kind, 'check');
  const closed = liveCard(background, null, {asks: questions.length, closed: true});
  assert.deepEqual(liveButtons(closed).row, ['fillAgain', 'openBrowser']);
  const unavailable = () => assert.fail('the challenge reached the answer store');
  assert.equal((await remember({settings: unavailable}, label, 'Yes', unavailable)).ok, false);
});
