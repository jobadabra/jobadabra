// A Send with no result (A103): what the Applying screen lists and what the page's panel is told, from the session the app holds.
// Replays the owner's 0.9.85 report (21-22 Dec 2026): the application stood in Ready to send and in Needs you at once, and a press there could send it twice.
// Real: renderer/ready-groups.js, renderer/pipeline-stage.js, lib/review.js. No browser, no site, no owner data.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';
import {readyGroups, reportStage} from '../renderer/ready-groups.js';
import {pipelineStage} from '../renderer/pipeline-stage.js';

const URL_ = 'https://jobs.example.test/apply/1';
const session = background => ({id: 'u1', url: URL_, company: 'Example', startedAt: '2026-12-21T09:00:00Z', background});
const page = () => ({url: `${URL_}#jobpilotto-fill=u1`, job: URL_, session: 'u1', tab: 3, total: 3, left: 0, watch: []});

test('J-unknown-send: a ready form, then a Send with no result: only Needs you, and the panel is told', () => {
  review._reset();
  const ready = session({mode: 'fill', state: 'ready_for_review', readyAt: 1});
  assert.deepEqual(readyGroups([], [ready]).submit.map(row => row.session?.id || row.id), ['u1'], 'before the press it is ready to send');
  const lost = session({mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, readyAt: 1, submittedAt: 2});
  assert.equal(readyGroups([], [lost]).submit.length, 0, 'nothing there offers Send');
  assert.equal(pipelineStage(lost), 'needs');
  assert.equal(review.report([lost], page()).session.resultUnknown, true, 'the page panel offers no Fill');
});

// A154 (owner, 22 Dec 2026, via coordinator 27, "Yes, ship it (Recommended)"): after Send the page's panel says what the drawer says; a page that moved on reads "Not confirmed yet" in both.
test('J-unknown-send: after Send the drawer and the page panel carry one headline for each page state', async () => {
  const {sessionCard} = await import('../renderer/live-card.js');
  for (const afterPress of ['form', 'refused', 'moved', '']) {
    review._reset();
    const sent = session({mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', readyAt: 1, submittedAt: 2, ...(afterPress ? {afterPress} : {})});
    const panel = review.report([sent], page()).session.sendTitle;
    assert.ok(panel && !/ready|submit/i.test(panel), `after ${afterPress || 'nothing read'} the panel never says ready`);
    assert.equal(panel, sessionCard(sent).title, `after ${afterPress || 'nothing read'}`);
  }
});

// A194 (the owner's live 0.9.95): "4 applications may have been sent: check them" opened an empty Ready to send tab; all four were in Needs you.
test('J-unknown-send: A194, the report\'s click goes where the jobs are at that moment', () => {
  const ready = session({mode: 'fill', state: 'ready_for_review', readyAt: 1});
  const lost = session({mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, readyAt: 1, submittedAt: 2});
  assert.equal(reportStage([lost]), 'needs');
  assert.equal(reportStage([lost, {...ready, id: 'u2', url: 'https://jobs.example.test/apply/2'}]), 'ready', 'a form still waits there');
  assert.equal(reportStage([]), 'ready');
});

// A179 (the owner's live 0.9.94): a ready form, then the person's Send at work: the page's panel said "Ready to submit" and offered Fill until the result came.
test('J-unknown-send: A179, while a Send runs the page panel is told "Sending", and once confirmed nothing of a Send', () => {
  review._reset();
  const running = review.report([session({mode: 'fill', state: 'ready_for_review', readyAt: 1, send: {step: 'pressing', at: 2, since: 2}})], page()).session;
  assert.ok(running.sending && /^Sending/.test(running.sendTitle), JSON.stringify(running));
  review._reset();
  const confirmed = review.report([session({mode: 'fill', state: 'receipt_confirmed', readyAt: 1, submittedAt: 2})], page()).session;
  assert.equal(confirmed.sending, undefined);
});

// The owner's morning of 23 Dec 2026: the app starts, three "Was it sent?" are over a day old, the Gmail check comes a little later and settles them. The owner was alerted all the same.
test('journey: three old "Was it sent?" wait for the morning\'s Gmail check, which settles them, and nobody is alerted; with Gmail off each is reported once with that reason', async () => {
  const {startUnknownSettle} = await import('../lib/unknown-settle.js');
  const {createProblemReporter} = await import('../lib/problem-report.js');
  const HOUR = 3_600_000, now = Date.now();   // clock: relative the press and the Gmail reads are set against now, as the app compares them
  const morning = connected => {
    const told = [], ended = [], kept = {settings: {lastMailOkAt: new Date(now - 14 * HOUR).toISOString()}, file: ''};
    const reporter = createProblemReporter({storage: {readText: () => kept.file, writeText: (_, text) => { kept.file = text; }}, record: (_, fields) => told.push(fields.code), flush() {}, enabled: () => true});
    let open = ['a', 'b', 'c'].map(id => ({id, url: `https://jobs.example.test/${id}`, background: {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: now - 30 * HOUR}}));
    const pass = startUnknownSettle({connected: () => connected, after() {}, log() {}, leaveOut() {}, report: said => reporter({...said, signal: 'state', check: 'sent-unknown-long'}),
      storage: {settings: () => kept.settings}, background: () => ({notSent: async () => true}), pipeline: {jobs: async () => ({jobs: []}), unapply: async () => ({ok: true}), onRunEnd() {}},
      terminals: {list: () => open, setOutcome: (id, outcome) => ended.push(outcome), remove: id => { open = open.filter(one => one.id !== id); }}});
    return {told, ended, pass, gmailRead: () => { kept.settings.lastMailOkAt = new Date(now).toISOString(); }};
  };
  const day = morning(true);
  await day.pass(); assert.deepEqual([day.told, day.ended], [[], []], 'they wait for the Gmail check: no problem');
  day.gmailRead(); await day.pass();
  assert.deepEqual([day.told, day.ended], [[], ['not submitted', 'not submitted', 'not submitted']]);
  const off = morning(false);
  await off.pass(); await off.pass();
  assert.deepEqual([off.told, off.ended], [['gmail-off', 'gmail-off', 'gmail-off'], []]);
});
