// Guard: money — the check after Find jobs drafts kits (AI credit): at most 5 a search, never again for a job tried, and it stops at a Stop, a gate or no browser.
// Plan 3/3 (owner, 19 Dec 2026: "Up to 5 new 70+ (Recommended)"; told the cost, "As designed, 5 jobs (Recommended)"). Code: lib/auto-check.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX, createAutoCheck, due} from '../../../lib/auto-check.js';

const job = (code, extra = {}) => ({code, url: `https://example.com/jobs/${code}`, title: 'Engineer', status: 'unreviewed', fit: 80, ...extra});
const storeOf = () => { let settings = {}; return {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }}; };
const readinessOf = answer => {
  const asked = [];
  return {asked, askedNow: () => false, checkOne: async (one, options) => { asked.push({url: one.url, options}); return answer(one); }};
};
const run = (jobs, answer, storage = storeOf()) => {
  const readiness = readinessOf(answer), told = [];
  const check = createAutoCheck({storage, readiness, list: async () => ({jobs}), progress: state => told.push(state)});
  return {check, readiness, told, storage};
};

test('picks only new Strong matches with no check, not LinkedIn, best first, at most 5', () => {
  const jobs = [job('low', {fit: 60}), job('seen', {status: 'saved'}), job('checked', {check: {simple: true}}), job('li', {url: 'https://www.linkedin.com/jobs/view/1'}),
    ...[71, 90, 75, 88, 80, 95].map(fit => job(`f${fit}`, {fit}))];
  assert.equal(MAX, 5);
  assert.deepEqual(due(jobs).map(one => one.fit), [95, 90, 88, 80, 75]);
  assert.deepEqual(due(jobs, {tried: ['https://example.com/jobs/f95']}).map(one => one.fit), [90, 88, 80, 75, 71]);
});

test('checks them one at a time as a background check, tells the window, and never tries a job twice', async () => {
  const {check, readiness, told, storage} = run([job('a'), job('b')], () => ({kit: {ok: true}, check: {simple: true}}));
  assert.deepEqual(await check(), ['https://example.com/jobs/a', 'https://example.com/jobs/b']);
  assert.deepEqual(readiness.asked.map(one => one.options), [{schedule: true, form: true}, {schedule: true, form: true}]);
  assert.deepEqual(told.map(state => [state.running, state.seen]), [[true, 0], [true, 1], [false, 0]]);
  readiness.asked.length = 0;
  assert.deepEqual(await check(), [], 'the next search does not check them again');
  assert.equal(readiness.asked.length, 0);
  assert.equal(storage.settings().autoCheck.tried.length, 2);
});

test('a Stop, a gate or no browser ends it; with no browser the job stays for the next search', async () => {
  for (const [why, answer, kept] of [['stop', {cancelled: true}, 0], ['gate', {kit: {ok: false, refused: true}}, 0], ['no browser', {kit: null, check: {unreadable: true, why: 'noBrowser'}}, 0], ['no network', {kit: {ok: true}, check: {unreadable: true, why: 'offline'}}, 0]]) {
    const {check, readiness, storage} = run([job('a'), job('b')], () => answer);
    assert.deepEqual(await check(), [], why);
    assert.equal(readiness.asked.length, 1, `${why}: the second job is not tried`);
    assert.equal((storage.settings().autoCheck?.tried || []).length, kept, `${why}: nothing marked tried`);
  }
});

test('never while the person\'s own check runs, and never two at once', async () => {
  const busy = readinessOf(() => ({kit: {ok: true}, check: {}}));
  busy.askedNow = () => true;
  assert.deepEqual(await createAutoCheck({storage: storeOf(), readiness: busy, list: async () => ({jobs: [job('a')]})})(), []);
  let release;
  const slow = {askedNow: () => false, checkOne: () => new Promise(resolve => { release = () => resolve({kit: {ok: true}, check: {}}); })};
  const check = createAutoCheck({storage: storeOf(), readiness: slow, list: async () => ({jobs: [job('a')]})});
  const first = check();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await check(), [], 'a second search while the first check runs starts nothing');
  release();
  assert.deepEqual(await first, ['https://example.com/jobs/a']);
});

test('the check starts only after a search that ended and its score queue, never after a stopped one; a failing hook is ignored', async () => {
  const {runAfterSearch} = await import('../../../lib/pipeline-tasks.js');
  const order = [], hooks = [() => order.push('check'), () => { throw new Error('boom'); }];
  let endQueue;
  const queue = new Promise(resolve => { endQueue = () => { order.push('queue'); resolve(); }; });
  const ran = runAfterSearch({run: {scored: 3}}, queue, hooks);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, [], 'nothing before the score queue ends');
  endQueue();
  assert.equal(await ran, true);
  assert.deepEqual(order, ['queue', 'check']);
  assert.equal(await runAfterSearch({run: {stopped: true}}, null, hooks), false, 'a stopped search starts nothing');
  assert.equal(await runAfterSearch(null, null, hooks), false, 'no run, nothing');
  assert.deepEqual(order, ['queue', 'check']);
});

test('a check the person starts meanwhile goes first: the next job waits for the next search', async () => {
  const storage = storeOf(), readiness = readinessOf(() => ({kit: {ok: true}, check: {simple: true}}));
  let pressed = false;
  readiness.askedNow = () => pressed;
  const original = readiness.checkOne;
  readiness.checkOne = async (...args) => { const done = await original(...args); pressed = true; return done; };
  const check = createAutoCheck({storage, readiness, list: async () => ({jobs: [job('a'), job('b')]})});
  assert.deepEqual(await check(), ['https://example.com/jobs/a']);
  assert.equal(readiness.asked.length, 1);
});
