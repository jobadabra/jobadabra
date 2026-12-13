// Re-score ONE job (owner, 13 Dec 2026: "we don't have an action button for 're-score'", and on the small refresh mark of an old score's ring: "clicking on this should re-score"):
// pages/rescore-run.js rescoreJob, the ring's mark (fit-ring.js) and which jobs offer it (job-row-model.js canRescore). The engine's side: tests/unit/ai/test_rescore_mode.py.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {document, window} = globalThis;
let answer, asked, toasts, refused, fits;
window.pilot = new Proxy({refresh: why => { asked.push(why); return answer(); }}, {get: (all, key) => all[key] || (async () => null)});
const run = await import('../../../renderer/pages/rescore-run.js');
const {fitRing} = await import('../../../renderer/fit-ring.js');
const {canRescore} = await import('../../../renderer/job-row-model.js');

const JOB = {url: 'https://jobs.example.test/1', code: 'ab12cd34', title: 'SRE', company: 'Example', fit: 74, stale: true, status: 'unreviewed'};
const how = {reload: async () => { how.reloads += 1; }, toast: (...args) => toasts.push(args), refuse: (...args) => refused.push(args), fitOf: () => fits, reloads: 0};
beforeEach(() => { asked = []; toasts = []; refused = []; fits = 82; how.reloads = 0; delete document.body.dataset.findCard; });

test('one press scores that one job: busy while it runs, then the new number; the big re-score\'s card never shows', async () => {
  const seen = [];
  const note = event => seen.push([event.detail?.job, run.rescoringJob(JOB), document.body.dataset.rescoring]);
  document.addEventListener('rescore-state', note);
  answer = async () => ({ok: true, run: {scored: 1}});
  await run.rescoreJob(JOB, how);
  document.removeEventListener?.('rescore-state', note);
  assert.deepEqual(asked, [{reason: 'rescore', job: 'ab12cd34'}]);
  assert.deepEqual(seen, [[JOB.url, true, undefined], [JOB.url, false, undefined]]);
  assert.equal(how.reloads, 1, 'the list is read again before the ring stops');
  assert.match(toasts[0][0], /82/);
  assert.match(toasts[0][1], /74/, 'the old number is said too');
  assert.equal(run.rescoring(), null);
});

test('a second press while it runs starts nothing; another job may start', async () => {
  let end;
  answer = () => new Promise(resolve => { end = resolve; });
  const first = run.rescoreJob(JOB, how);
  await run.rescoreJob(JOB, how);
  assert.equal(asked.length, 1);
  end({ok: true, run: {scored: 1}});
  await first;
});

test('no new score: it says the old one stays; a refusal says its own reason; a stopped run says nothing', async () => {
  answer = async () => ({ok: true, run: {scored: 0}});
  await run.rescoreJob(JOB, how);
  assert.match(toasts[0][1], /74/);
  assert.equal(toasts[0][3], 'warn');
  answer = async () => ({ok: false, error: 'No AI credit left', credit: true});
  await run.rescoreJob(JOB, how);
  assert.equal(refused.length, 1);
  assert.equal(toasts.length, 1);
  answer = async () => ({ok: false, run: {stopped: 'you'}});
  await run.rescoreJob(JOB, how);
  assert.equal(toasts.length, 1);
  assert.equal(run.rescoringJob(JOB), false, 'never left spinning');
});

test('Always on runs it on GitHub: it says the score comes later', async () => {
  answer = async () => ({ok: true, cloud: true});
  await run.rescoreJob(JOB, how);
  assert.match(toasts[0][0], /GitHub/);
});

test('while Find jobs runs it waits, as the big re-score does', async () => {
  document.body.dataset.findCard = 'searching';
  await run.rescoreJob(JOB, how);
  assert.equal(asked.length, 0);
  assert.equal(toasts[0][3], 'warn');
});

test('the ring: the refresh mark of an old score is a button that re-scores, not a click on the ring; busy keeps the number and cannot be pressed', () => {
  let presses = 0, rings = 0;
  const ring = fitRing(74, '', true, null, {run: () => { presses += 1; }, busy: false, label: 'Re-score', tip: 'Re-score · uses your AI'});
  const host = document.createElement('div');
  host.addEventListener('click', () => { rings += 1; });
  host.append(ring);
  const mark = ring.querySelector('.fit-old-badge');
  assert.equal(mark.tagName, 'BUTTON');
  assert.equal(mark.getAttribute('aria-label'), 'Re-score');
  mark.click();
  assert.deepEqual([presses, rings], [1, 0]);
  const busy = fitRing(74, '', true, null, {run: () => {}, busy: true, label: 'Re-scoring', tip: ''});
  assert.ok(busy.classList.contains('is-rescoring'));
  assert.equal(busy.querySelector('span').textContent, '74');
  assert.equal(busy.querySelector('button'), null);
  const still = fitRing(74, '', true);
  assert.equal(still.querySelector('.fit-old-badge'), null, 'applied, dismissed: no mark that does nothing (owner, 13 Dec 2026)');
  assert.ok(still.classList.contains('is-old'), 'the number keeps its old look');
});

test('offered for a job you may still apply to that has a score, old or current', () => {
  assert.equal(canRescore(JOB), true);
  assert.equal(canRescore({...JOB, stale: false}), true);
  for (const patch of [{fit: null}, {code: ''}, {status: 'applied'}, {stage: 'Interviewing'}, {status: 'dismissed'}, {origin: 'Inbound'}]) assert.equal(canRescore({...JOB, ...patch}), false, JSON.stringify(patch));
});
