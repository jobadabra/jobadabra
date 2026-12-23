// What the run panel says about an ended Apply batch and a scheduled Apply run (renderer/apply-run-model.js; owner, 23 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyRunLine, applyRunView} from '../../../renderer/apply-run-model.js';
import {runPill, unsavedRun} from '../../../renderer/run-status.js';
import {messages} from '../../../i18n/catalogs/pages/apply-runs.js';

const job = (status, title, reason = '') => ({status, title, company: 'Example Works', url: `https://jobs.example.test/${title}`, reason});
const batch = (jobs, more = {}, run = {}) => ({id: 1, kind: 'applyBatch', ok: true, ...run, batch: {asked: jobs.length, jobs, ...more}});
const pill = run => runPill(run).slice(0, 2);

test('a batch: how many started of how many asked, each job with its state and why, then Applying', () => {
  const run = batch([job('started', 'A'), job('started', 'B'), job('ineligible', 'C', 'Needs a permit')], {asked: 5, waitingForYou: 2}), view = applyRunView(run);
  assert.equal(view.title, '2 of 5 applications started');
  assert.equal(view.summary, 'Not taken again: 2 waiting for you in Applying.');
  assert.deepEqual(view.rows.map(row => [row.title, row.label, row.tone, row.reason]), [['A', 'Started', 'good', ''], ['B', 'Started', 'good', ''], ['C', 'Not eligible', 'warn', 'Needs a permit']]);
  assert.deepEqual([view.next.go, pill(run)], ['applying', ['Completed', 'good']]);
  assert.equal(applyRunLine(batch([job('started', 'A')])), '1 application started');
});

test('nothing started, stopped by you, stopped by the AI: said as such, and Start again', () => {
  const none = batch([job('failed', 'A', 'The page did not open')]), you = batch([], {asked: 3}, {stopped: 'you'}), ai = batch([job('not-started', 'A')], {halted: 'No credit left'});
  assert.deepEqual([none, you, ai].map(run => [applyRunView(run).title, applyRunView(run).next.go, ...pill(run)]),
    [['No application was started', 'again', 'Not run', 'warn'], ['Preparing stopped', 'again', 'Stopped by you', 'neutral'], ['No application was started', 'again', 'Stopped', 'warn']]);
  assert.equal(applyRunView(ai).summary, 'No credit left');
  assert.equal([none, you, ai].some(unsavedRun), false);
});

test('a scheduled run names its jobs by group and says how many more there are; an older one keeps its counts', () => {
  const tally = {unsure: 0, ready: 1, sent: 2, auto: 0, needs: 4}, jobs = [['sent', 'A'], ['sent', 'B'], ['ready', 'C'], ['needs', 'D']].map(([group, title]) => ({group, title, company: 'Example Works', url: ''}));
  const view = applyRunView({kind: 'applyForMe', ok: true, tally, jobs});
  assert.deepEqual(view.rows.map(row => [row.title, row.label]), [['A', 'Sent'], ['B', 'Sent'], ['C', 'Ready to send'], ['D', 'Needs you']]);
  assert.deepEqual([view.more, view.next.go], ['And 3 more in Applying.', 'ready']);
  const old = applyRunView({kind: 'applyForMe', ok: true, tally});
  assert.deepEqual([old.rows, old.more, old.title], [[], '', view.title]);
  assert.equal(applyRunView({kind: 'applyForMe', ok: true, tally: {waits: 1}}).next.go, 'schedules');
});

test('any other run is not an Apply run; every language has the same words', () => {
  assert.deepEqual([applyRunView({kind: 'search', ok: true}), applyRunView(null), applyRunView({batch: {}, live: true}), applyRunLine({kind: 'mail'})], [null, null, null, '']);
  for (const [locale, words] of Object.entries(messages)) assert.deepEqual(Object.keys(words).sort(), Object.keys(messages.en).sort(), locale);
});
