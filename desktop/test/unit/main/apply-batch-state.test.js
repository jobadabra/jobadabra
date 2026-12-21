// lib/apply-batch-state.js: the Apply batch while it prepares: every step told to the window, Stop, a deadline per step, and the AI's first "cannot go on" stops the batch.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEADLINES, batchHooks, createBatchState} from '../../../lib/apply-batch-state.js';

const world = () => {
  const sent = [], timers = [];
  let t = 1000;
  const state = createBatchState({toWindow: (event, value) => sent.push([event, value]), now: () => t, setTimer: (fn, ms) => { timers.push({fn, ms}); return timers.length; }, clearTimer: () => {}});
  return {state, sent, timers, tick: ms => { t += ms; }};
};

test('each step reaches the window with its numbers and since when; why fewer go on is counted', () => {
  const {state, sent} = world(), ctx = state.begin(10);
  ctx.step('tailor', 2, 6, 'SRE · Glacier Labs');
  ctx.left('failed', 2);
  ctx.left('ineligible');
  const last = sent.at(-1)[1];
  assert.deepEqual([last.state, last.step, last.at, last.total, last.job, last.kept, last.left], ['preparing', 'tailor', 2, 6, 'SRE · Glacier Labs', 7, {failed: 2, ineligible: 1}]);
  ctx.end();
  assert.deepEqual(sent.at(-1), ['applyBatch', null], 'a batch that ended takes its card away');
});

test('the AI\'s "cannot go on" stops the batch at once, with its own words; other failures do not', () => {
  const {state, sent} = world(), ctx = state.begin(6);
  assert.equal(ctx.limited('src.ai.providers.contract.AiUnavailable: Gemini unavailable (HTTP 503)'), false);
  assert.equal(ctx.signal.aborted, false);
  assert.equal(ctx.limited('src.ai.providers.contract.AiLimit: Gemini: your Google API key has no credit'), true);
  assert.equal(ctx.signal.aborted, true);
  assert.deepEqual([sent.at(-1)[1].state, sent.at(-1)[1].error], ['stopped', 'Gemini: your Google API key has no credit']);
  ctx.end();
  assert.equal(sent.at(-1)[1].state, 'stopped', 'its card stays until the next batch');
  const other = state.begin(3);
  assert.equal(other.limited({final: true, message: 'Google refused the Gemini API key'}), true, "a JS adapter's final error counts too");
});

test('a step past its deadline fails with its own words, and a stopped batch starts no step', async () => {
  const {state, timers} = world(), ctx = state.begin(2);
  const hanging = ctx.within('tailor', () => new Promise(() => {}));
  assert.equal(timers.at(-1).ms, DEADLINES.tailor);
  timers.at(-1).fn();
  assert.deepEqual(await hanging, {ok: false, late: true, error: 'No answer from the AI in 4 minutes'});
  assert.deepEqual([state.current().state, state.current().error, ctx.signal.aborted], ['stopped', 'No answer from the AI in 4 minutes', true], 'a late step stops the batch: no next job beside a call still waiting');
  let ran = false;
  assert.equal((await ctx.within('kit', () => { ran = true; return {ok: true}; })).stopped, true);
  assert.equal(ran, false);
  assert.equal(state.stop(), true);
  assert.equal(state.current().byYou, true);
});

test('the card ends also when the start throws, so the next batch is never refused (review of #4807)', async () => {
  const {state, sent} = world();
  const hooks = batchHooks(state.begin(3), {kit: async () => ({ok: true})});
  await assert.rejects(hooks.run(async () => { throw new Error('the store did not answer'); }), /the store did not answer/);
  assert.deepEqual(sent.at(-1), ['applyBatch', null]);
  assert.equal(state.current(), null);
  const done = batchHooks(state.begin(2), {kit: async () => ({ok: true})});
  await done.run(async () => ({ok: true, outcomes: [{status: 'started'}, {status: 'ineligible'}]}));
  assert.equal(state.current(), null, 'a finished batch takes its card away');
});

// The owner's 10-job batch of 17 Dec 2026: held for his form check at 03:54, and the log said nothing after its list read, so it read as stuck.
test('the log says a batch started, each step, the step it is still on, and how it ended (held for the check)', async () => {
  const lines = [], timers = [];
  let clock = 0;
  const hooks = batchHooks(null, {kit: async () => ({ok: true}), log: (area, text, data) => lines.push([text, data]), setTimer: fn => { timers.push(fn); return 1; }, clearTimer: () => timers.splice(0), now: () => clock});
  const held = await hooks.run(async () => {
    hooks.report('Preparing 1 of 2', {step: 'kit', at: 1, total: 2, job: 'A · B'});
    clock = 6 * 60_000;
    timers[0]();
    return {ok: true, mode: 'auto', check: {plan: 'p1', jobs: [{url: 'u1'}, {url: 'u2'}]}};
  });
  assert.equal(held.check.plan, 'p1');
  assert.deepEqual(lines.map(([text]) => text), ['batch started', 'batch step', 'batch still under way', 'batch ended']);
  assert.deepEqual(lines[1][1], {step: 'kit', at: 1, total: 2}, 'no job title in the log');
  assert.equal(lines[2][1].minutes, 6);
  assert.deepEqual(lines[3][1], {ok: true, heldForCheck: 2, outcomes: {}});
  assert.equal(timers.length, 0, 'the watch ends with the batch');
});

// Run 50709809629 (apply-3of8, apply-6of8): a list read began, a job was written outside the app (the harness; for a person the engine, the extension or Always on), then Start
// joined that read and found no job. The person's press must read the list fresh.
test('Start never acts on a job list read that began before the press', async () => {
  const {sharedRead} = await import('../../../lib/shared-read.js');
  let stored = [], release, began;
  const gate = new Promise(resolve => { release = resolve; }), running = new Promise(resolve => { began = resolve; });
  const list = sharedRead('jobs', async () => { const seen = [...stored]; began(); await gate; return seen; });
  const before = list();   // a read already running, from before the press
  await running;
  stored = ['https://jobs.example.test/new'];   // the outside write
  const hooks = batchHooks(null, {kit: async () => ({ok: true}), setTimer: () => 1, clearTimer: () => {}});
  const pressed = hooks.run(() => list());
  release();
  assert.deepEqual(await before, []);
  assert.deepEqual(await pressed, ['https://jobs.example.test/new']);
});
