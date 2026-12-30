// The wait for the own copy's fill (lib/own-browser-wiring.js waitFilled) on a fake clock: a slow computer or site is not a fill that stood still.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {filledCount} from '../../../lib/own-browser-jobs.js';
import {MOVE_MS, waitFilled} from '../../../lib/own-browser-wiring.js';

const held = n => ({snapshot: {fields: Array.from({length: n}, (_, i) => ({id: `f${i}`, label: `Question ${i}`, value: `answer ${i}`}))}});

/** The page at `at` seconds, as `timeline` says: [from, filled fields, the extension's own fill mark on the page]. -> what the wait read, and after how many seconds. */
async function run(want, timeline) {
  let ms = 0;
  const now = () => timeline.findLast(([from]) => from * 1000 <= ms);
  const cdp = {send: async (method, {expression}) => { assert.match(expression, /jobpilottoFill/); return {result: {value: now()[2]}}; }};
  const got = await waitFilled(cdp, want, {handoffOf: async () => held(now()[1]), sleep: async span => { ms += span; }, now: () => ms});
  return {got: filledCount(got), seconds: ms / 1000};
}

// Why (beta of 30 Dec 2026, apply-4of8 and 7of8, "less" on slow Macs): the count stood at 0 while the page loaded and was judged, and 9 s of that read as a finished fill.
test('a fill that has not started yet is waited for', async () => {
  assert.equal((await run(3, [[0, 0, ''], [20, 0, 'running'], [22, 3, 'running']])).got, 3);
});

test('a fill still running that stands still is waited for', async () => {
  assert.equal((await run(3, [[0, 0, 'running'], [2, 1, 'running'], [30, 3, 'done']])).got, 3);
});

test('a fill that ended with less is answered soon after it ended', async () => {
  for (const state of ['done', 'error', 'account', 'no-form', 'stopped']) {
    const read = await run(3, [[0, 0, ''], [20, 2, state]]);
    assert.equal(read.got, 2, state);
    assert.ok(read.seconds < 35, `${state}: ${read.seconds} s`);
  }
});

test('a fill that never starts ends at the hang guard', async () => {
  const read = await run(3, [[0, 0, '']]);
  assert.equal(read.got, 0);
  assert.ok(read.seconds >= 120 && read.seconds < 125, `${read.seconds} s`);
});

// Guard: release — without it a step's hang cap can be shorter than a move the app still allows, and a beta goes red on a slow Mac for a move that would have happened (30 Dec 2026).
test('the e2e steps that wait for a move allow the app\'s own limits for it', () => {
  const caps = JSON.parse(fs.readFileSync(new URL('../../../e2e/hang-caps.json', import.meta.url), 'utf8')).apply.steps;
  const cap = head => Object.entries(caps).find(([name]) => name.startsWith(head))[1].seconds * 1000;
  for (const head of ['Background automation hands a bot check', 'Full automation hands a bot check']) assert.ok(cap(head) >= 180000 + MOVE_MS, `${head}: ${cap(head)} ms`);   // 180 s: the step's own hand-off wait before the move
  assert.ok(cap('the app quits on a form stopped at a bot check') >= 2 * MOVE_MS, 'the restart step moves the form twice');
});
