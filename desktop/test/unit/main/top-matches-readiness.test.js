// Prepare top matches on this Mac is Apply readiness on the top matches: each of the best open jobs without a kit goes through the one step (its kit, then its form check), saying its own notices.
// Why (8 Nov 2026, owner, R2: "every Apply goes through Apply readiness"; spec 2026-11-07-apply-readiness-design.md answer 2): it ran the engine's kits mode, which drafted kits and never read a form.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keepReadiness} from '../../../lib/apply-readiness-registry.js';
import {registerJobActionsHandlers} from '../../../lib/job-actions-handlers.js';

const row = (code, fit, more = {}) => ({code, url: `https://jobs.example/${code}`, title: 'Analyst', company: 'Birch', status: 'unreviewed', fit, posted_at: '2026-11-01', ...more});

function rig(jobs, {browser = async () => true} = {}) {
  const handlers = new Map(), storage = {settings: () => ({})}, asked = [];
  let finished;
  const done = new Promise(resolve => { finished = resolve; });
  keepReadiness(storage, {checkOne: async (job, options) => { asked.push([job.code, options]); if (asked.length === 3) finished(); return {kit: {ok: true}, check: null}; }});
  registerJobActionsHandlers({DEMO: false, allowanceBlock: async () => null, cloud: () => false, dispatchCloud: () => { throw new Error('this Mac only'); }, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, needBrowser: browser,
    log: () => {}, needsNotion: () => null, storage, jobsList: async () => ({jobs})});
  return {press: () => handlers.get('command')({}, 'kits'), asked, done};
}

test('the three best open jobs without a kit each go through Apply readiness, with their notices', async () => {
  const {press, asked, done} = rig([row('low', 40), row('c', 80), row('a', 95), row('kitted', 99, {kit: true}), row('b', 90), row('gone', 97, {status: 'applied'}), row('d', 70)]);
  const answer = await press();
  assert.match(answer.text, /apply readiness on your top 3 matches/i);
  assert.match((await press()).text, /already running/, 'a second press while it runs starts nothing (code review of R2: it drafted the same kits twice)');
  await done;
  assert.deepEqual(asked.map(([code]) => code), ['a', 'b', 'c'], 'best fit first, whatever the list order; a job with a kit, an applied one and a low fit are left out');
  assert.ok(asked.every(([, options]) => options?.notices === 'all'), 'each says its own kit notices');
});

// Gitar on #3630 (8 Nov 2026): the run was marked only after the jobs list was read, so two presses during that read both started it.
test('two presses at once start one run: the second, arriving while the first reads the jobs list, says it is already running', async () => {
  const {press, asked, done} = rig([row('a', 95), row('b', 90), row('c', 80)]);
  const answers = await Promise.all([press(), press()]);
  await done;
  assert.equal(answers.filter(answer => /already running/.test(answer.text)).length, 1, answers.map(answer => answer.text).join(' | '));
  assert.deepEqual(asked.map(([code]) => code), ['a', 'b', 'c'], 'each job once');
});

test('no top match lacks a kit: nothing runs and the answer says so', async () => {
  const {press, asked} = rig([row('a', 95, {kit: true})]);
  assert.match((await press()).text, /nothing to prepare/);
  assert.deepEqual(asked, []);
});

test('without Jobadabra\'s browser it is downloaded first, and only then are the matches prepared; a cancelled download prepares none', async () => {
  let arrive;
  const jobs = [row('a', 95), row('b', 90), row('c', 80)], first = rig(jobs, {browser: () => new Promise(resolve => { arrive = resolve; })});
  assert.match((await first.press()).text, /top 3 matches/);
  assert.deepEqual(first.asked, [], 'no kit before the browser');
  arrive(true);
  await first.done;
  assert.equal(first.asked.length, 3);
  const cancelled = rig(jobs, {browser: async () => false});
  await cancelled.press();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(cancelled.asked, []);
  assert.match((await cancelled.press()).text, /top 3 matches/, 'the next press starts again');
});
