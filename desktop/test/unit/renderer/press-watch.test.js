// A press that changes nothing in the window within a second is told once with only its button's fixed id (renderer/pages/press-watch.js); a press that changes anything, or a button it does not know, says nothing.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BUTTONS, QUIET_MS, createPressWatch} from '../../../renderer/pages/press-watch.js';

function rig() {
  const told = [], timers = [], changes = [];
  const clock = {at: 0};
  const press = createPressWatch({observe: onChange => { changes.push(onChange); return () => {}; }, later: (work, ms) => timers.push({work, ms}), tell: fields => told.push(fields), now: () => clock.at});
  return {press, told, timers, changes, clock};
}

test('a press that shows nothing for a second is told once, by the button\'s id alone', () => {
  const r = rig();
  r.press('apply');
  assert.deepEqual(r.timers.map(timer => timer.ms), [QUIET_MS]);
  r.timers[0].work();
  assert.deepEqual(r.told, [{signal: 'silent', button: 'apply'}]);
});

test('any change of the window in that second means the press was seen; one that is not a known button, or a watch that breaks, says nothing and never throws', () => {
  const seen = rig();
  seen.press('continue');
  seen.changes[0]();
  seen.timers[0].work();
  assert.deepEqual(seen.told, []);
  const other = rig();
  other.press('Fill it again');
  other.press(undefined);
  assert.deepEqual([other.timers.length, other.told], [0, []]);
  const broken = createPressWatch({observe: () => { throw new Error('no document'); }, tell: () => assert.fail('nothing to tell')});
  assert.doesNotThrow(() => broken('stop'));
  const failing = createPressWatch({observe: () => () => {}, later: work => work(), tell: () => { throw new Error('bridge gone'); }});
  assert.doesNotThrow(() => failing('use'));
});

test('every id it can say is one the app\'s reporter lets out', async () => {
  const {BUTTONS: allowed} = await import('../../../lib/problem-report.js');
  assert.deepEqual(BUTTONS.filter(button => !allowed.includes(button)), []);
});

test('the same button pressed 3 times in 30 s is one struggle with its id and the number; slower presses, or other buttons, are not', () => {
  const r = rig();
  for (const at of [0, 10_000, 20_000]) { r.clock.at = at; r.press('send'); }
  assert.deepEqual(r.told, [{signal: 'struggle', button: 'send', code: 'repeat', n: 3}]);
  r.clock.at = 25_000; r.press('send');
  assert.equal(r.told.length, 1, 'a new count starts after one is told');
  const slow = rig();
  for (const at of [0, 20_000, 40_000, 60_000]) { slow.clock.at = at; slow.press('continue'); }
  const mixed = rig();
  for (const button of ['apply', 'continue', 'apply', 'continue', 'apply']) mixed.press(button);
  assert.deepEqual([slow.told, mixed.told.map(each => each.signal)], [[], ['struggle']], 'the third apply is the only one');
});

test('the app lets a struggle out with its fixed code and number, and nothing else', async () => {
  const {cleanProblem} = await import('../../../lib/problem-report.js');
  assert.deepEqual(cleanProblem({signal: 'struggle', button: 'send', code: 'repeat', n: 3, text: 'Acme'}), {signal: 'struggle', code: 'repeat', button: 'send', n: 3});
  assert.equal(cleanProblem({signal: 'struggle', code: 'anything'}).code, 'other');
});

test('presses on three different applications are no struggle; three on one application are (A298, 24 Dec 2026)', () => {
  const told = [];
  const press = createPressWatch({observe: () => () => {}, later: () => {}, tell: fields => told.push(fields), now: () => 1000});
  for (const id of ['a', 'b', 'c']) press('continue', id);
  assert.deepEqual(told, []);
  press('continue', 'a'); press('continue', 'a');
  assert.deepEqual(told, [{signal: 'struggle', button: 'continue', code: 'repeat', n: 3}], 'the application is never named in the report');
});

test('answers to three different questions of one application are no struggle; three on one question are (A327, 24 Dec 2026)', () => {
  const told = [];
  const press = createPressWatch({observe: () => () => {}, later: () => {}, tell: fields => told.push(fields), now: () => 1000});
  for (const question of ['First name', 'Location (City)', 'Phone']) press('answer', 'b262ec5c', question);
  assert.deepEqual(told, [], 'the 15:35 alert: three Answer presses, one per question');
  press('answer', 'b262ec5c', 'Phone'); press('answer', 'b262ec5c', 'Phone');
  assert.deepEqual(told, [{signal: 'struggle', button: 'answer', code: 'repeat', n: 3}], 'the question is never named in the report');
});

test('each Answer and Use press names its question to the counter (A327)', async () => {
  const {readFileSync} = await import('node:fs');
  const read = name => readFileSync(new URL(`../../../renderer/pages/${name}`, import.meta.url), 'utf8');
  assert.match(read('held-answer-press.js'), /pressed\('answer', item\.id, given\.map\(each => each\.question\)\.join\('\\n'\)\)/);
  assert.match(read('need-proposal.js'), /pressed\('use', item\.id, key\)/);
  assert.match(read('need-send.js'), /pressed\('use', item\.id, label\)/);
  assert.match(read('press-watch.js'), /pressed = \(button, about, what\) => \{ watch \|\|= inWindow\(\); watch\(button, about, what\); \}/, 'the page helper passes the question on');
});
