// Guard: data — a failure caused by the computer's own sleep, or a pause a site asked for and the app keeps, never reaches the owner as a "New error", and a store read it broke is asked again after waking.
// Why (D17, D21; 20 Dec 2026, the owner's Telegram): the Mac slept twice during a background fill (238 s, 100 s); a Notion read came back as "exit 1, no error line" (Sentry JOBADABRA-APP-6Z) though the store said
// "NoAnswer: Notion did not answer", and the AI call as "Failed to fetch" (6Y). A LinkedIn 429 the app handled with its one-day pause was a third alert (6X).
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import {test} from 'node:test';
import {aroundWake, crossedSleep, resetSleepForTests, watchSleep, WAKE_SETTLE_MS} from '../../../lib/awake.js';
import {namelessError, notForSentry} from '../../../lib/nameless.js';
import {errorKindOf} from '../../../lib/pipeline-run.js';
import {runFailure} from '../../../lib/run-failure.js';
import * as engine from '../../../lib/store/engine.js';

const NO_ANSWER = '{"error": "NoAnswer: Notion did not answer"}';

test('the store\'s own reason is the error line, never "exit 1, no error line"', () => {
  assert.equal(errorKindOf(NO_ANSWER), 'NoAnswer');
  assert.equal(errorKindOf(JSON.stringify({error: "OSError: [Errno 22] Invalid argument: 'C:/Users/Ada/Acme.pdf'"})), 'OSError errno 22', 'the number, never the path');
  assert.equal(errorKindOf('{"error": "OperationalError: database is locked"}'), 'OperationalError', 'as before');
  assert.equal(errorKindOf('{"error": "a sentence that names Acme: no class"}'), '', 'only a class name, never the message');
  const failure = runFailure({code: 1, timedOut: '', tail: [], errorKind: errorKindOf(NO_ANSWER)});
  assert.equal(namelessError(failure.error, 'NoAnswer'), 'NoAnswer');
  assert.notEqual(namelessError('McDonald'), 'McDonald', 'a tail line that only looks like a class name is masked (review on #5019)');
});

test('a run that crossed a sleep, or ended while the computer was still waking, is counted but not sent as an error', () => {
  resetSleepForTests();
  const power = new EventEmitter();
  let clock = 1e12;
  watchSleep(power, () => {}, () => clock);
  const before = 0;   // sleptMs() when the store call began
  assert.equal(crossedSleep(before, clock), false);
  power.emit('suspend'); clock += 238_000; power.emit('resume');   // 16:47, then 16:49 on the owner's Mac
  assert.equal(crossedSleep(before, clock + 1000), true);
  assert.equal(aroundWake(clock + 3000), true, 'the AI call failed 3 s after waking');
  assert.equal(aroundWake(clock + WAKE_SETTLE_MS + 1), false);
  const asleep = runFailure({code: 1, timedOut: '', tail: [], errorKind: 'NoAnswer', slept: true});
  assert.deepEqual([asleep.aroundSleep, notForSentry('run_failed', asleep)], [true, true]);
  const awake = runFailure({code: 1, timedOut: '', tail: [], errorKind: 'NoAnswer'});
  assert.equal(notForSentry('run_failed', awake), false, 'the same failure while awake is still an error');
  assert.equal(notForSentry('run_failed', runFailure({code: 124, timedOut: 'no output for 16 min', slept: true, tail: []})), false, 'the watchdog counts only awake time: never quiet');
  assert.equal(notForSentry('run_failed', runFailure({code: 1, timedOut: '', slept: true, tail: ['Traceback (most recent call last):', 'KeyError: \'score\'']})), false, 'a crash of ours across a sleep is still reported (review on #5019)');
  assert.equal(notForSentry('run_failed', runFailure({code: 1, timedOut: '', slept: true, tail: ['requests.exceptions.ConnectionError: connection reset']})), true, 'a connection the sleep broke');
  assert.equal(notForSentry('run_warning', {job: 'extension fill', warning: 'The AI did not answer: Failed to fetch', aroundSleep: true}), true);
  assert.equal(notForSentry('run_warning', {job: 'extension fill', warning: 'The AI did not answer: Failed to fetch'}), false);
  resetSleepForTests();
});

test('a site that asked us to slow down and was left alone, as planned, is no alert; other warnings are', () => {
  assert.equal(notForSentry('run_warning', {warning: 'LinkedIn asked us to slow down: left alone for now (HTTP 429)'}), true);
  assert.equal(notForSentry('run_warning', {warning: 'LinkedIn showed a sign-in or check page: not answered, nothing more is read this time'}), false);
  assert.equal(notForSentry('run_failed', {error: 'LinkedIn asked us to slow down: left alone for now (HTTP 429)'}), false, 'a failed run stays one');
});

test('a store read the sleep broke is asked once more after waking; a call that must not be sent twice is not, and a silent read while awake is asked once more', async () => {
  const waits = [], answers = [{code: 1, stdout: NO_ANSWER, slept: true}, {code: 0, stdout: '{"result": {"ok": 1}}'}];
  const run = async () => answers.shift();
  assert.deepEqual(await engine.call({}, 'applications', 'section', {}, {run, wait: ms => { waits.push(ms); }}), {ok: 1});
  assert.equal(waits.length, 1);
  assert.ok(waits[0] >= 10_000, 'at least 10 s; longer while the computer is still waking');
  // A silent read while awake is asked once more too since 23 Dec 2026 (APP-73, lib/store/engine.js READS); a write never is.
  for (const [method, slept, asked] of [['add', true, 1], ['section', false, 2]]) {   // set_section is asked again since 21 Dec 2026: it replaces its section (lib/store/engine.js AGAIN)
    let calls = 0;
    const once = async () => { calls++; return {code: 1, stdout: NO_ANSWER, slept}; };
    await assert.rejects(engine.call({}, 'applications', method, {}, {run: once, wait: () => {}}), /NoAnswer/);
    assert.equal(calls, asked, `${method}, slept ${slept}`);
  }
});

test('the reports go through the one quiet rule, and each run tells whether it crossed a sleep', () => {
  const handlers = fs.readFileSync(new URL('../../../lib/telemetry-handlers.js', import.meta.url), 'utf8');
  assert.match(handlers, /if \(!notForSentry\(kind, fields\)\) sentryClient\.capture/);
  assert.match(handlers, /runFailure\(\{code, timedOut, stopped, tail, errorKind, slept\}\)/);
  assert.match(handlers, /The AI did not answer: \$\{fields\.reason\}`, site: fields\.site, aroundSleep: aroundWake\(\)/);
  assert.match(fs.readFileSync(new URL('../../../lib/pipeline-run.js', import.meta.url), 'utf8'), /slept = crossedSleep\(sleptBefore\)/);
});
