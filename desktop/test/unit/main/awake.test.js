// The watchdogs measure on the awake clock: a Mac asleep is not a run gone quiet (7 Oct 2026: a scheduled refresh was stopped twice for
// "no output for 15 min", the moment the Mac woke up).
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {watchSleep, noteTick, sleptMs, awakeNow, awakeSinceWake, resetSleepForTests} from '../../../lib/awake.js';
import {stale, ORPHAN} from '../../../lib/orphans.js';

test('the time asleep is left out of the awake clock', () => {
  resetSleepForTests();
  const power = new EventEmitter(), logged = [];
  let clock = 1_000_000;
  watchSleep(power, (...args) => logged.push(args), () => clock);
  assert.equal(awakeSinceWake(clock), Infinity);
  power.emit('suspend');
  clock += 20 * 60_000;   // 20 min with the lid closed
  assert.equal(sleptMs(clock), 20 * 60_000, 'while asleep, the sleep so far');
  power.emit('resume');
  assert.equal(sleptMs(clock + 5000), 20 * 60_000);
  assert.equal(awakeNow(clock + 5000), clock + 5000 - 20 * 60_000);
  assert.equal(awakeSinceWake(clock + 5000), 5000);
  assert.equal(logged.find(line => /slept/.test(line[1]))[2].slept_s, 1200);
  resetSleepForTests();
});

// JOB-PILOTTO-APP-14: a run was stopped for "no output for 530 min": the Mac slept overnight without Electron sending suspend/resume.
// Timers freeze while asleep, so a gap between two ticks of the app's own heartbeat is sleep.
test('a sleep with no suspend event is found from a gap between heartbeat ticks', () => {
  resetSleepForTests();
  noteTick(1_000_000);
  noteTick(1_005_000);                       // a normal 5 s tick
  assert.equal(sleptMs(1_005_000), 0);
  noteTick(1_005_000 + 530 * 60_000);        // the next tick comes 530 min later
  assert.equal(sleptMs(1_005_000 + 530 * 60_000), 530 * 60_000 - 5000);
  assert.equal(awakeSinceWake(1_005_000 + 530 * 60_000 + 5000), 5000);
  resetSleepForTests();
});

test('a sleep that suspend/resume reported is not counted twice by the heartbeat', () => {
  resetSleepForTests();
  const power = new EventEmitter();
  let clock = 2_000_000;
  watchSleep(power, () => {}, () => clock);
  noteTick(clock);
  power.emit('suspend');
  clock += 20 * 60_000;
  power.emit('resume');
  noteTick(clock);
  assert.equal(sleptMs(clock), 20 * 60_000);
  assert.equal(awakeSinceWake(clock), 0);
  resetSleepForTests();
});

test('the orphan watchdog does not count sleep as running or as quiet', () => {
  const seen = new Map(), run = pid => ({pid, elapsed: 10 * 60, cpu: 5, command: 'python -m src daily'});
  assert.deepEqual(stale([run(1)], seen, 0, ORPHAN, 0), []);
  // An hour later by the wall clock, of which the computer slept 59 min: ps says 70 min, CPU unchanged; awake, one minute passed.
  const later = {...run(1), elapsed: 70 * 60};
  assert.deepEqual(stale([later], seen, 60_000, ORPHAN, 59 * 60_000), []);
});

// Why (31 Dec 2026, telemetry): a Windows computer asleep for 342 of 344 minutes, no suspend event. On waking, the silence watchdog's timer ran before the heartbeat's,
// so the sleep was not counted yet: the scheduled search was stopped for "no output for 125 min" and told as abandoned, with under 2 minutes awake.
test('a watchdog that reads the clock before the heartbeat ticks after a sleep still leaves the sleep out', () => {
  resetSleepForTests();
  noteTick(1_000_000);
  const lastOutput = awakeNow(1_000_000);
  const woke = 1_000_000 + 125 * 60_000;
  assert.equal(awakeNow(woke) - lastOutput, 5000, 'only one tick of it was awake time');
  noteTick(woke);   // the heartbeat's own tick, coming second, counts nothing again
  assert.equal(sleptMs(woke), 125 * 60_000 - 5000);
  resetSleepForTests();
});

test('with no heartbeat (a test, a CLI) the awake clock is the wall clock', () => {
  resetSleepForTests();
  assert.equal(awakeNow(1_000_000), 1_000_000);
  assert.equal(awakeNow(9_000_000), 9_000_000);
});
