// A press that changes nothing in the window within a second is told once with only its button's fixed id (renderer/pages/press-watch.js); a press that changes anything, or a button it does not know, says nothing.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BUTTONS, QUIET_MS, createPressWatch} from '../../../renderer/pages/press-watch.js';

function rig() {
  const told = [], timers = [], changes = [];
  const press = createPressWatch({observe: onChange => { changes.push(onChange); return () => {}; }, later: (work, ms) => timers.push({work, ms}), tell: fields => told.push(fields)});
  return {press, told, timers, changes};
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
