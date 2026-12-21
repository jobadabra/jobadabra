// Guard: data — a store call never hangs a background poll: it has a total deadline on the wall clock, is asked once more when it was safe to ask again, and the sleep that caused it is in the log.
// Why (21 Dec 2026, the owner's Telegram 10:50 and Sentry JOBADABRA-APP-71 "src.stores call: TimeoutError"): applications.set_section started at 02:32:59 during a dark wake (Power Nap), ended
// at 02:47:23 after 864 s with "The read operation timed out", and the job it belonged to was skipped; the app's only sleep line came at 03:18, the end of a suspend that began at 00:51.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {noteTick, resetSleepForTests, watchSleep} from '../../../lib/awake.js';
import * as engine from '../../../lib/store/engine.js';

const OK = '{"result": {"ok": 1}}';
// A store run that answers only when stopped (`hang`), or at once. `stops` counts the stops the deadline made.
function fakeStore(answers) {
  const stops = [];
  let ticks = null;
  const run = (_storage, _args, _line, _env, {onChild}) => {
    const next = answers.shift();
    if (next !== 'hang') return Promise.resolve(next);
    return new Promise(done => onChild({stop: () => done({code: null, stdout: ''})}));
  };
  return {run, stops, every: fn => { ticks = fn; return {unref() {}}; }, tick: () => ticks?.(), stop: child => { stops.push(1); child.stop(); }};
}

test('a store write that hangs through a sleep past its deadline is stopped and asked once more; the second answer is the call\'s', async () => {
  let clock = 0, asleep = 0;
  const store = fakeStore(['hang', {code: 0, stdout: OK}]), waits = [];
  const answer = engine.call({}, 'applications', 'set_section', {}, {run: store.run, every: store.every, stop: store.stop, now: () => clock, slept: () => asleep, wait: ms => { waits.push(ms); }});
  clock += engine.DEADLINE_MS + 1; asleep += engine.DEADLINE_MS;   // the wall clock moved on through a sleep: 14 minutes in the owner's case
  store.tick();
  assert.deepEqual(await answer, {ok: 1});
  assert.equal(store.stops.length, 1);
  assert.equal(waits.length, 1, 'waits for the network to settle first');
});

// Review on #5029: a slow call while awake, or one that must not be sent twice, is never cut; and a clean answer at the deadline is the call's.
test('the deadline cuts only a call that crossed a sleep and is safe to ask again; a clean answer at the deadline wins', async () => {
  for (const [method, sleptToo] of [['set_section', false], ['add', true]]) {
    let clock = 0, asleep = 0, finish = null;
    const store = fakeStore([]);
    const run = (_s, _a, _l, _e, {onChild}) => new Promise(done => { onChild({stop: () => done({code: null, stdout: ''})}); finish = done; });
    const answer = engine.call({}, 'applications', method, {}, {run, every: store.every, stop: store.stop, now: () => clock, slept: () => asleep, wait: () => {}});
    clock += engine.DEADLINE_MS + 1; if (sleptToo) asleep += 60_000;
    store.tick();
    assert.equal(store.stops.length, 0, `${method}: not stopped`);
    finish({code: 0, stdout: OK});
    assert.deepEqual(await answer, {ok: 1});
  }
  let clock = 0, asleep = 0, finish = null;
  const store = fakeStore([]);
  const run = (_s, _a, _l, _e, {onChild}) => new Promise(done => { onChild({stop: () => {}}); finish = done; });   // the child had already answered when the tick came
  const answer = engine.call({}, 'applications', 'set_section', {}, {run, every: store.every, stop: store.stop, now: () => clock, slept: () => asleep, wait: () => {}});
  clock += engine.DEADLINE_MS + 1; asleep += 60_000;
  store.tick();
  finish({code: 0, stdout: OK});
  assert.deepEqual(await answer, {ok: 1}, 'its clean answer, not "did not answer"');
});

test('a write the sleep broke (the store\'s own TimeoutError) is asked once more, as a read is', async () => {
  const store = fakeStore([{code: 1, stdout: '{"error": "TimeoutError: The read operation timed out"}', slept: true}, {code: 0, stdout: OK}]);
  assert.deepEqual(await engine.call({}, 'applications', 'set_section', {}, {run: store.run, every: store.every, stop: store.stop, wait: () => {}}), {ok: 1});
});

test('the sleep is told when it starts, and a sleep found only by the heartbeat is told too', () => {
  resetSleepForTests();
  const power = new EventEmitter(), said = [];
  let clock = 1e12;
  watchSleep(power, (_area, text, fields) => said.push([text, fields]), () => clock);
  power.emit('suspend');
  assert.match(said.at(-1)?.[0] || '', /going to sleep/, 'a dark wake later runs work while macOS still says asleep: the log shows when the sleep began');
  clock += 8805_000; power.emit('resume');
  noteTick(clock + 5000);
  noteTick(clock + 5000 + 210_000);   // timers stood still 210 s with no suspend event (02:32:59 → 02:36:29)
  assert.match(said.at(-1)?.[0] || '', /slept.*no suspend event/);
  assert.equal(said.at(-1)[1].slept_s, 205);
  resetSleepForTests();
});
