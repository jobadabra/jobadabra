// The owner's app quit mid-batch on 16 Dec 2026 (19:19 UTC) without asking (coordinator 27, 17 Dec): a preparing Apply batch is work a quit asks about, the quit's asker is logged,
// and a page that died is loaded again instead of leaving the app. Guards lib/apply-handlers.js (critical.during), lib/lifecycle.js beforeQuit, lib/renderer-gone.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {reloadGone} from '../../../lib/renderer-gone.js';

const read = file => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');

test('a person\'s Apply batch is registered as work a quit must not cut off (lib/critical.js); its quit test is in lifecycle.test.js', () => {
  assert.match(read('lib/apply-handlers.js'), /critical\.during\('Preparing your Apply batch'/);
});

test('a page that died is loaded again; a page closing with its window is not', () => {
  let reloaded = 0;
  const window = {isDestroyed: () => false, webContents: {reload: () => { reloaded++; }}};
  assert.equal(reloadGone(window, {reason: 'crashed', exitCode: 1}), true);
  assert.equal(reloadGone(window, {reason: 'oom'}), true);
  assert.equal(reloadGone(window, {reason: 'clean-exit', exitCode: 1}), false);
  assert.equal(reloadGone({...window, isDestroyed: () => true}, {reason: 'killed'}), false);
  assert.equal(reloaded, 2);
});

test('a page that keeps dying as it loads is reloaded at most twice a minute, then left and said once', () => {
  let reloaded = 0, time = 0;
  const said = [], window = {isDestroyed: () => false, webContents: {reload: () => { reloaded++; }}};
  const gone = () => reloadGone(window, {reason: 'launch-failed'}, (area, text) => said.push(text), () => time);
  assert.deepEqual([gone(), gone(), gone(), gone()], [true, true, false, false]);
  assert.equal(said.filter(text => /keeps dying/.test(text)).length, 1, 'said once');
  time = 61_000;
  assert.equal(gone(), true, 'a minute later it may try again');
  assert.equal(reloaded, 3);
});

test('a batch that was preparing when the app closed is said at the next start, once, and Start again\'s forget ends it', async () => {
  const {createBatchState} = await import('../../../lib/apply-batch-state.js');
  const {batchView} = await import('../../../renderer/batch-card.js');
  const kept = [], sent = [];
  const first = createBatchState({toWindow: (_, state) => sent.push(state), keep: open => kept.push(open), now: () => 5});
  first.begin(6);
  assert.deepEqual(kept.at(-1), {asked: 6, since: 5}, 'remembered while it prepares');
  const next = createBatchState({toWindow: (_, state) => sent.push(state), keep: open => kept.push(open), open: kept.at(-1)});
  assert.deepEqual(next.current(), {state: 'ended', asked: 6, since: 5});
  assert.equal(kept.at(-1), null, 'said once: the start after this one finds nothing');
  const view = batchView(next.current());
  assert.deepEqual([view.action, view.pill.label], ['again', 'App closed']);
  assert.match(view.note, /The app closed while it prepared 6 applications\. Nothing was sent/);
  assert.equal(next.forget(), true);
  assert.equal(next.current(), null);
  const stopped = createBatchState({keep: open => kept.push(open)});
  stopped.begin(2); stopped.stop();
  assert.equal(kept.at(-1), null, 'a batch the person stopped is not said again');
});
