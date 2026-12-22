// Two fingers go back (owner, 22 Dec 2026): which wheel events are a swipe, when it goes back, and where Back lands.
import assert from 'node:assert/strict';
import test from 'node:test';
import {FULL, QUIET_MS, holdsTyping, rest, start, takesSideways, wheel} from '../../../renderer/swipe.js';

/** Feeds [dx, dy] events 10 ms apart, then lets the fingers rest. -> {fired: how many times it went back, pull: the largest shown} */
function swipe(events, {refused} = {}) {
  let state = start(), fired = 0, pull = 0;
  events.forEach(([dx, dy = 0], i) => { const one = wheel(state, {dx, dy, at: 1000 + i * 10}, refused); state = one.state; pull = Math.max(pull, one.pull); if (one.fire) fired++; });
  if (rest(state).fire) fired++;
  return {fired, pull};
}
const push = (size, times) => Array.from({length: times}, () => [-size]);

test('a long sideways swipe goes back once, a short one slides away, the other direction does nothing', () => {
  assert.deepEqual(swipe(push(40, 5)), {fired: 1, pull: 1});
  assert.deepEqual(swipe(push(20, 4)), {fired: 0, pull: 80 / FULL});
  assert.deepEqual(swipe(push(-40, 8)), {fired: 0, pull: 0});
});

test('the momentum after the fingers lift never goes back a second time', () => {
  assert.equal(swipe([...push(60, 4), ...[30, 14, 10, 8, 6].map(n => [-n]), ...push(60, 6)]).fired, 1);
});

test('a scroll that starts mostly up or down, or diagonally, never becomes a swipe', () => {
  assert.equal(swipe([[0, 40], ...push(60, 6)]).fired, 0);
  assert.equal(swipe([[-30, 30], ...push(60, 6)]).fired, 0);
});

test('pulled far and pushed back again: nothing happens', () => assert.equal(swipe([...push(50, 5), [200]]).fired, 0));

test('where the place takes sideways movement, the whole gesture is refused, asked once', () => {
  let asked = 0;
  assert.deepEqual([swipe(push(40, 8), {refused: () => { asked++; return true; }}), asked], [{fired: 0, pull: 0}, 1]);
});

test('after a rest it is a new gesture', () => {
  let state = wheel(start(), {dx: 0, dy: 40, at: 0}).state;
  state = wheel(state, {dx: -40, dy: 0, at: QUIET_MS + 1}).state;
  assert.equal(state.kind, 'back');
});

test('the live view, a sideways scroller and an open dialog keep the swipe; typed words keep their drawer', () => {
  let dialog = null;
  globalThis.document = {querySelector: () => dialog, body: {}};
  globalThis.getComputedStyle = node => ({overflowX: node.overflowX || 'visible'});
  const node = (over = {}) => ({closest: () => null, scrollWidth: 100, clientWidth: 100, parentElement: null, ...over});
  assert.equal(takesSideways(node()), false);
  assert.equal(takesSideways(node({closest: selector => selector.includes('.live-view')})), true);
  assert.equal(takesSideways(node({parentElement: node({scrollWidth: 300, overflowX: 'auto'})})), true);
  dialog = {};
  assert.equal(takesSideways(node()), true);
  const box = (value, defaultValue) => ({querySelectorAll: () => [{value, defaultValue}]});
  assert.deepEqual([holdsTyping(box('Zur', '')), holdsTyping(box('Alex', 'Alex')), holdsTyping(null)], [true, false, false]);
});

test('one history: a tab, one fill and the list again are steps Back returns through, with the list where it was scrolled', async () => {
  const main = {scrollTop: 0};
  globalThis.document = {querySelector: () => main};
  globalThis.requestAnimationFrame = run => run();
  const history = await import('../../../renderer/pages/nav-history.js');
  const seen = [];
  history.initHistory({openView: name => seen.push(name), openPanel: () => {}, panelOpen: () => false, run: () => null, setRun: () => {}});
  history.registerPart('reports', part => seen.push(part));
  history.visitView('focus');
  history.visitView('reports');
  history.visitPart('reports', 'fills', 'weekly');
  main.scrollTop = 420;
  history.visitPart('reports', 'fills/a1', 'fills');
  history.visitView('reports');   // the sidebar again on the same page: no new step
  assert.equal(history.previousIs('reports', 'fills'), true);
  main.scrollTop = 0;
  history.go('back');
  assert.deepEqual([seen.splice(0), main.scrollTop], [['fills'], 420]);
  history.go('back');
  history.go('back');
  assert.deepEqual([seen, history.canGoBack()], [['weekly', 'focus'], false]);
});
