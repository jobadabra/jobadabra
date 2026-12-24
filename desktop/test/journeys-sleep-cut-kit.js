// A journey scenario of Apply, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): the Mac sleeps with its lid closed while a schedule prepares two jobs.
// A289, 24 Dec 2026, the owner's Mac: the first draft died on its connection and was told as "Application kit is broken"; the second job's kit was drafted again though another check had made it.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {createReadiness} from '../lib/apply-readiness.js';
import {awakeAgain, crossedSleep, resetSleepForTests, sleptMs, watchSleep} from '../lib/awake.js';
import {trackKit} from '../lib/everyday-flows.js';
import {startFlowHealth} from '../lib/flow-health.js';
import {runFailure} from '../lib/run-failure.js';

test('scenario A289: the computer sleeps through a scheduled kit draft: it is made again once awake, no broken flow is told, and a kit another check made is kept', async t => {
  resetSleepForTests();
  t.after(() => { startFlowHealth(null); resetSleepForTests(); });
  t.mock.timers.enable({apis: ['Date'], now: 1e12});
  const power = new EventEmitter(), told = [], drafted = [];
  watchSleep(power);
  startFlowHealth({storage: {writeText() {}, readText: () => ''}, version: '1.0.0', track() {}, setTimer: () => 1, clearTimer() {}, record: (_, item) => { if (item.act === 'end') told.push([item.outcome, item.reason]); }});
  const kits = new Map([['b2', {id: 'r2', stage: 'Kit ready'}]]);   // made by another check after the schedule read its list
  // The engine: the first draft meets the sleep and loses its connection, the next one works.
  const prepareKit = code => trackKit('batch', async said => {
    const before = sleptMs(), first = !drafted.length;
    drafted.push(code);
    if (first) { power.emit('suspend'); t.mock.timers.tick(313_000); }
    const lines = first ? ['anthropic.APIConnectionError: Connection error.'] : [], slept = crossedSleep(before), exit = first ? 1 : 0;
    said(exit, lines, null, slept);
    if (!exit) kits.set(code, {id: 'r1', stage: 'Kit ready'});
    return {ok: !exit, ...(runFailure({code: exit, tail: lines, slept})?.aroundSleep && exit ? {slept: true} : {})};
  });
  let looks = 0;
  const readiness = createReadiness({storage: {settings: () => ({}), saveSettings() {}}, prepareKit, match: async () => ({}), compare: async () => ({}), readForm: async () => ({unreadable: true, why: 'timeout'}),
    settled: stop => awakeAgain(stop, async () => { looks += 1; assert.equal(drafted.length, 1, 'nothing is drafted while asleep'); t.mock.timers.tick(5000); if (looks === 3) power.emit('resume'); }),
    call: async (_, entity, method, {url} = {}) => (method === 'get' ? kits.get(url.slice(-2)) || null : null)});
  for (const code of ['a1', 'b2']) assert.equal((await readiness.checkOne({url: `https://jobs.example.test/${code}`, code, title: code, kit: false}, {schedule: true})).kit.ok, true, code);
  assert.deepEqual(drafted, ['a1', 'a1']);
  assert.deepEqual(told.map(([outcome]) => outcome), ['handoff', 'ok'], 'no failure is told');
});
