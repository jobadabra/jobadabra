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
