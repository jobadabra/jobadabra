// The page's own "what is left" in the app's log (lib/page-left.js): counts and reasons, never a name; two numbers for one form are reported once (A259, 23 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLeftWatch, leftLine} from '../../../lib/page-left.js';

const facts = (...whys) => ({fields: 8, filled: 8 - whys.length, left: whys.map((why, at) => ({label: `Private question ${at}`, why}))});
function rig() {
  const lines = [], timers = new Map();
  let done = false, alerts = 0, id = 0;
  const watch = createLeftWatch({log: line => lines.push(line), formDone: () => done, alert: () => { alerts += 1; }, setTimer: fn => { timers.set(++id, fn); return id; }, clearTimer: at => timers.delete(at)});
  return {watch, lines, alerts: () => alerts, waiting: () => timers.size, form: is => { done = is; }, pass: () => { for (const [at, fn] of [...timers]) { timers.delete(at); fn(); } }};
}

test('a line at each change says the count and the reasons, never a field\'s name', () => {
  const r = rig();
  for (const each of [facts('empty', 'empty', 'unticked'), facts('empty', 'empty', 'unticked'), facts('something else'), facts()]) r.watch.seen(each);
  assert.deepEqual(r.lines, [{left: 3, empty: 2, unticked: 1}, {left: 1, other: 1}, {left: 0}]);
  assert.doesNotMatch(JSON.stringify(r.lines), /Private/);
  assert.deepEqual(leftLine(facts('typed', 'no-file')), {left: 2, typed: 1, 'no-file': 1});
});

test('the form says done and the page says two left: reported once, only when it lasts', () => {
  const r = rig();
  r.watch.seen(facts('empty'));
  assert.equal(r.waiting(), 0, 'both say something is left');
  r.form(true);
  r.watch.seen(facts('empty', 'empty'));
  r.watch.seen(facts());
  r.pass();
  assert.equal(r.alerts(), 0, 'they agreed again in time');
  r.watch.seen(facts('empty', 'empty'));
  r.pass(); r.watch.seen(facts('empty')); r.pass();
  assert.equal(r.alerts(), 1);
});

test('a view that closed reports nothing', () => {
  const r = rig();
  r.form(true); r.watch.seen(facts('empty')); r.watch.stop(); r.pass();
  assert.equal(r.alerts(), 0);
});
