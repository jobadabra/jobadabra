import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import v8 from 'node:v8';
import vm from 'node:vm';
import {watch} from '../../../lib/notify-watch.js';

function run(emit) {
  const note = new EventEmitter(), seen = [];
  let fire = null;
  watch(note, {onShown: () => seen.push('shown'), onFailed: () => seen.push('failed'), onMissing: () => seen.push('missing'),
    timer: fn => { fire = fn; return 1; }, clear: () => { fire = null; }});
  if (emit) note.emit(emit);
  fire?.();
  return seen;
}

test('a notification macOS shows is delivered, and nothing else happens', () => assert.deepEqual(run('show'), ['shown']));
test('a notification macOS refuses is reported as failed', () => assert.deepEqual(run('failed'), ['failed']));
test('a notification macOS never confirms (not allowed for this app) falls back after the wait', () => assert.deepEqual(run(null), ['missing']));

// Electron holds a notification's object weakly: one nobody keeps is collected, and its "show" and "click" never fire (22 Dec 2026: "never showed it" for notices macOS took).
test('a notification is held while macOS may still answer or the person may click it, and let go after', async () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc'), tick = () => new Promise(done => setImmediate(done));
  const send = () => { const note = new EventEmitter(); watch(note, {onShown: () => {}, onFailed: () => {}, onMissing: () => {}, timer: () => 1, clear: () => {}}); return new WeakRef(note); };
  const shown = send(), gone = send();
  shown.deref().emit('show'); gone.deref().emit('close');
  await tick(); gc(); await tick(); gc();
  assert.ok(shown.deref(), 'still there for its click');
  assert.equal(gone.deref(), undefined, 'a closed one is let go');
});

test('a "show" that comes after the wait is reported with how long it took', () => {
  const note = new EventEmitter(), seen = [];
  let fire = null, clock = 0;
  watch(note, {onShown: () => seen.push('shown'), onFailed: () => {}, onMissing: () => seen.push('missing'), onLate: ms => seen.push(`late ${ms}`), now: () => clock,
    timer: fn => { fire = fn; return 1; }, clear: () => {}});
  fire(); clock = 14000; note.emit('show');
  assert.deepEqual(seen, ['missing', 'late 14000']);
});

test('macOS gets 10 seconds to answer before the message is shown a second time', () => {
  let waited = 0;
  watch(new EventEmitter(), {onShown: () => {}, onFailed: () => {}, onMissing: () => {}, timer: (_fn, ms) => { waited = ms; return 1; }, clear: () => {}});
  assert.equal(waited, 10000);
});
