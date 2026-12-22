// A197's two leftovers: a Gmail check with one update opens that job, and a batch of one (just begun, or gone on after a restart) opens its own.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {tellContinuing} from '../../../lib/background-continue-notice.js';
import {mailResult} from '../../../lib/pipeline-tasks.js';
import {notice} from '../../../lib/run-history.js';
import {begunToast} from '../../../renderer/batch-card.js';

const URL_ = 'https://jobs.example/acme/1';
const log = updates => ['Gmail: reading new emails…', `Updated job: ${URL_}`, 'Updates:', ...updates, 'Mail: 1 new email(s) classified, 1 update(s)'];

test('A197: a Gmail check with one update opens that job; with two, its run', () => {
  const one = mailResult(log(['❌ Rejected · Acme — Engineer'])), two = mailResult(log(['❌ Rejected · Acme — Engineer', '🎉 Offer · Acme — Designer']));
  assert.deepEqual(notice({id: 7, kind: 'mail', ok: true, ...one}).target, {view: 'jobs', job: URL_});
  assert.deepEqual(notice({id: 7, kind: 'mail', ok: true, ...two}).target, {run: 7});
});

test('A197: a batch of one names its job when it begins', () => {
  assert.deepEqual(begunToast({asked: 1, mode: 'fill', jobCodes: ['c1']}).target, {view: 'sessions', job: 'c1'});
  assert.deepEqual(begunToast({asked: 2, mode: 'fill', jobCodes: ['c1', 'c2']}).target, {view: 'sessions'});
});

test('A197: one application gone on after a restart opens its session', () => {
  const said = [];
  tellContinuing(1, (_, toast) => said.push(toast.target), 's1');
  tellContinuing(3, (_, toast) => said.push(toast.target), '');
  assert.deepEqual(said, [{view: 'sessions', session: 's1'}, {view: 'sessions'}]);
});
