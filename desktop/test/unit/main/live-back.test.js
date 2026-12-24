// lib/live-back.js: a live view whose connection closed comes back by itself (A288, owner live on 0.9.107, 23 Dec 2026: the lid was closed and the drawer's picture stayed gone).
// The clock, the pauses and the sleep are the test's own.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createComeBack, PAUSES} from '../../../lib/live-back.js';

function rig({answers = [], sleepsFor = 0} = {}) {
  const s = {now: 0, asleep: sleepsFor > 0, opens: 0, wanted: true, lines: [], left: sleepsFor};
  const comeBack = createComeBack({clock: () => s.now, asleep: () => s.asleep, log: (...line) => s.lines.push(line[2]),
    pause: async ms => { if (s.asleep) { if ((s.left -= ms) <= 0) s.asleep = false; } else s.now += ms; }});
  s.again = () => comeBack('s1', {current: () => s.wanted, open: async () => { assert.equal(s.asleep, !!s.stuck, 'nothing is tried while the computer sleeps'); s.opens += 1; const next = answers.shift(); if (next instanceof Error) throw next; return next ?? {ok: true}; }});
  return s;
}

test('the computer wakes up: one try, at once', async () => {
  const s = rig({sleepsFor: 60_000});
  assert.equal(await s.again(), 'back');
  assert.deepEqual([s.opens, s.now], [1, 0]);
  assert.deepEqual(s.lines, [{session: 's1', end: 'back', tries: 1, awakeMs: 0}]);
});

test('a browser that answers late is tried again; one that never does ends after a few tries', async () => {
  const late = rig({answers: [{ok: false}, new Error('no answer')]});
  assert.deepEqual([await late.again(), late.opens], ['back', 3]);
  const never = rig({answers: Array(20).fill({ok: false})});
  assert.deepEqual([await never.again(), never.opens, never.now], ['failed', PAUSES.length, PAUSES.reduce((sum, ms) => sum + ms, 0)]);
});

test('a closed page is told at once, and a view hidden meanwhile is left alone', async () => {
  const gone = rig({answers: [{ok: false, closed: true}]});
  assert.deepEqual([await gone.again(), gone.opens], ['gone', 1]);
  const hidden = rig(); hidden.wanted = false;
  assert.deepEqual([await hidden.again(), hidden.opens], ['over', 0]);
});

test('a view that drops again and again while the computer is awake uses up its tries; one that stood a while starts anew', async () => {
  const s = rig(), ends = [];
  for (let n = 0; n <= PAUSES.length; n++) ends.push(await s.again());
  assert.deepEqual(ends, [...Array(PAUSES.length).fill('back'), 'failed']);
  assert.equal(await s.again(), 'back', 'the next Watch live has all its tries');
  s.now += 60_000;
  for (let n = 0; n < PAUSES.length; n++) assert.equal(await s.again(), 'back');
});

test('a night of short wakes leaves the picture there in the morning', async () => {
  const s = rig();
  for (let wake = 0; wake < 40; wake++) { s.asleep = true; s.left = 1000; assert.equal(await s.again(), 'back', `wake ${wake}`); s.now += 5000; }
});

test('a wake-up nobody told the app of does not hold the picture for ever', async () => {
  const s = rig({sleepsFor: Infinity}); s.stuck = true;
  assert.deepEqual([await s.again(), s.opens], ['back', 1]);
});
