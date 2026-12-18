// What "Use" on a proposed answer shows while the employer's form checks the value (renderer/use-attempt.js settleAttempt, drawn by pages/need-proposal.js).
// Why (owner's 0.9.71 retest, 18 Dec 2026, A02): on 9fin, Use on the last numeric field left the editor disabled on "Checking…" after the form had the value and the app had
// recorded 0 left (the fill's answer took 18.2 s); only closing and reopening the drawer cleared it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {CHECK_LIMIT_MS, armCheck, isCurrent, settleAttempt} from '../../../renderer/use-attempt.js';

const LABEL = 'Expected salary (GBP)';
const atPress = {pending: [LABEL]};
const waiting = {state: 'waiting', value: '85000', at: 1000, report: atPress};

test('9fin: a fresh report with the field no longer empty settles "Checking…" as filled, in place, before the fill\'s own answer', () => {
  const zeroLeft = {pending: [], optional: [], seenAt: 1500};
  assert.equal(settleAttempt(waiting, zeroLeft, LABEL, 1000 + 2000).state, 'filled');
  assert.equal(settleAttempt(waiting, atPress, LABEL, 1000 + 2000).state, 'waiting', 'the report from the press itself proves nothing');
  assert.equal(settleAttempt(waiting, {pending: [LABEL], seenAt: 1500}, LABEL, 1000 + 2000).state, 'waiting', 'a fresh report that still lists it: keep checking');
});

test('a report that reached the window before the press never settles it (Claude review on #4926)', () => {
  assert.equal(settleAttempt(waiting, {pending: [], seenAt: 999}, LABEL, 1000 + 2000).state, 'waiting', 'on its way before Use: it says nothing about the value');
  assert.equal(settleAttempt(waiting, {pending: []}, LABEL, 1000 + 2000).state, 'waiting', 'one with no receipt time (read when the window opened) is older than any press');
  const source = fs.readFileSync(new URL('../../../renderer/pages/session-needs.js', import.meta.url), 'utf8');
  assert.match(source, /reviewStates\.set\(state\.id, \{\.\.\.state, seenAt: Date\.now\(\)\}\)/, 'each report is stamped as it reaches the window');
});

test('a check that takes too long becomes a recoverable error, never a disabled editor for good', () => {
  const late = settleAttempt(waiting, atPress, LABEL, 1000 + CHECK_LIMIT_MS);
  assert.equal(late.state, 'failed');
  assert.equal(late.timedOut, true);
  assert.equal(late.value, '85000', 'the typed value stays in the box for Use again');
  assert.equal(settleAttempt(waiting, atPress, LABEL, 1000 + CHECK_LIMIT_MS - 1).state, 'waiting');
});

test('a filled row that a fresh report lists as empty again reads as failed (as before); nothing else changes', () => {
  const filled = {state: 'filled', value: '85000', report: atPress};
  assert.equal(settleAttempt(filled, {pending: [LABEL]}, LABEL, 5000).state, 'failed');
  assert.equal(settleAttempt(filled, {pending: []}, LABEL, 5000).state, 'filled');
  assert.equal(settleAttempt(filled, atPress, LABEL, 5000).state, 'filled', 'the same report as at the press');
  assert.equal(settleAttempt(undefined, atPress, LABEL, 5000), undefined);
});

test('only a real report settles a waiting row: one with no pending or missing list proves nothing (Claude review on #4926)', () => {
  assert.equal(settleAttempt(waiting, {proposals: [], seenAt: 2000}, LABEL, 3000).state, 'waiting');
  assert.equal(settleAttempt(waiting, {missing: [], seenAt: 2000}, LABEL, 3000).state, 'filled');
});

test('the time limit is armed when Use is pressed, so a fill that never answers and never redraws still ends (Codex review on #4926)', () => {
  const timers = new Map(), armed = [];
  const later = (fn, ms) => { armed.push({fn, ms}); return armed.length; };
  armCheck(timers, 'job|salary', 1000, () => 'redrawn', {now: 1000, later});
  armCheck(timers, 'job|salary', 1000, () => 'redrawn', {now: 1500, later});
  assert.equal(armed.length, 1, 'once per field');
  assert.equal(armed[0].ms, CHECK_LIMIT_MS);
  assert.equal(armed[0].fn(), 'redrawn');
  assert.equal(timers.has('job|salary'), false, 'the fired timer is forgotten');
  const source = fs.readFileSync(new URL('../../../renderer/pages/need-proposal.js', import.meta.url), 'utf8');
  assert.ok(source.indexOf('armCheck(timers, key') < source.indexOf('await window.pilot.sessionFillField'), 'armed before the fill is awaited');
});

test('an answer from a superseded Use never overwrites the newer attempt (Codex review on #4926)', () => {
  assert.equal(isCurrent({state: 'waiting', at: 2000}, 1000), false, 'a newer Use was pressed: the old answer is ignored');
  assert.equal(isCurrent({state: 'failed', timedOut: true, at: 1000}, 1000), true, 'the same attempt, timed out: its late answer still lands');
  assert.equal(isCurrent(undefined, 1000), false);
  const source = fs.readFileSync(new URL('../../../renderer/pages/need-proposal.js', import.meta.url), 'utf8');
  const press = source.slice(source.indexOf('await window.pilot.sessionFillField'));
  for (const awaited of ['sessionFillField', 'saveContactField']) {
    const after = press.slice(press.indexOf(awaited));
    assert.ok(after.indexOf('isCurrent(used.get(key), at)') < after.indexOf('used.set(key'), `checked after ${awaited}, before any write`);
  }
});

test('a new Use re-arms the limit for its own attempt, even while the old attempt\'s timer is still pending (Claude review on #4926)', () => {
  const timers = new Map(), armed = [], cleared = [];
  const later = (fn, ms) => { armed.push({fn, ms}); return armed.length; };
  const clear = id => cleared.push(id);
  armCheck(timers, 'job|salary', 1000, () => 'first', {now: 1000, later, clear});
  armCheck(timers, 'job|salary', 9000, () => 'second', {now: 9000, later, clear});
  assert.equal(armed.length, 2, 'the second attempt gets its own timer');
  assert.deepEqual(cleared, [1], 'the old attempt\'s timer is cleared');
  assert.equal(armed[1].ms, CHECK_LIMIT_MS);
});

test('the fill\'s own failure wins over a row a report already settled as filled (Claude review on #4926)', () => {
  const source = fs.readFileSync(new URL('../../../renderer/pages/need-proposal.js', import.meta.url), 'utf8');
  const press = source.slice(source.indexOf('await window.pilot.sessionFillField'));
  assert.ok(press.indexOf('if (!filled?.ok)') < press.indexOf('saveContactField'), 'a failed fill is shown before anything else');
  assert.doesNotMatch(press.slice(0, press.indexOf('saveContactField')), /state === 'filled'\) \{[^}]*return/, 'a row already settled still saves the contact detail (Codex review on #4926)');
});
