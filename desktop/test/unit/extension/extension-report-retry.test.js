// After the app starts again, Chrome's extension is heard within a few seconds, not on its next 30 s alarm (extension/report-retry.js, used by extension/tab-report.js).
// The owner, 17 Dec 2026 on dc8efa3: a session drawer sat on "Checking Chrome…" for 23 s after a restart ("loads forever… ok, it loaded, but slow"); asked via AskUserQuestion: "Extension retries fast (Recommended)".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {REPORT_PERIOD_MINUTES} from '../../../../extension/report-alarm.js';
import {RECENT_MS, RETRY_MS, RETRY_SPAN_MS, createReportRetry} from '../../../../extension/report-retry.js';

const fakeClock = () => {
  let now = 0;
  const timers = [];
  return {now: () => now, schedule: (fn, ms) => timers.push({at: now + ms, fn}),
    run(until) { for (;;) { timers.sort((a, b) => a.at - b.at); const next = timers[0]; if (!next || next.at > until) { now = until; return; } timers.shift(); now = next.at; next.fn(); } }};
};

test('the app unreachable (it is restarting): the report is tried again every few seconds, so the app is heard within one retry of its start', () => {
  const clock = fakeClock(), tries = [];
  const retry = createReportRetry({schedule: clock.schedule, now: clock.now});
  let appUp = true;
  const report = () => { tries.push(clock.now()); if (appUp) retry.ok(); else retry.failed(report); };
  report();                       // the app answers
  appUp = false;                  // it quits and starts again
  report();                       // the next report finds no app
  clock.run(9_000);               // the app comes back at 9 s
  appUp = true;
  clock.run(9_000 + RETRY_MS);
  assert.ok(tries.length >= 3, 'tried again while the app was down');
  assert.ok(tries.at(-1) - 9_000 <= RETRY_MS, 'heard within one retry of the app starting');
  const count = tries.length;
  clock.run(60_000);
  assert.equal(tries.length, count, 'once heard, no more retries: the 30 s alarm goes on as before');
});

test('the retries end inside one alarm period, and an app closed for a while is asked by the alarm alone, as before', () => {
  const clock = fakeClock(), tries = [];
  const retry = createReportRetry({schedule: clock.schedule, now: clock.now});
  retry.ok();                     // the app answered at 0 s, then quit for good
  const report = () => { tries.push(clock.now()); retry.failed(report); };
  report();
  clock.run(30_000);
  assert.ok(RETRY_SPAN_MS < REPORT_PERIOD_MINUTES * 60_000, 'the retries stay inside one alarm period');
  assert.ok(tries.at(-1) <= RETRY_SPAN_MS, 'no retry past the span');
  assert.ok(tries.length <= Math.ceil(RETRY_SPAN_MS / RETRY_MS) + 1);
  const count = tries.length;
  clock.run(RECENT_MS + 1);
  report();                       // an alarm long after the app's last answer
  clock.run(RECENT_MS + 60_000);
  assert.equal(tries.length, count + 1, 'no retries for an app closed longer than RECENT_MS');
  const fresh = createReportRetry({schedule: clock.schedule, now: clock.now}), seen = [];
  const again = () => { seen.push(clock.now()); fresh.failed(again); };
  again();                        // a worker that never heard the app (Chrome started first)
  clock.run(clock.now() + 60_000);
  assert.equal(seen.length, 1, 'never heard: the alarm alone');
});

test('only an app that did not answer is retried; one that refused (a 401) is not, and the tab report uses it', () => {
  const source = fs.readFileSync(new URL('../../../../extension/tab-report.js', import.meta.url), 'utf8');
  assert.match(source, /connected\(true\);\s*retry\.ok\(\);/, 'a report that went through ends the retries');
  assert.match(source, /retry\.failed\(reportAgain, error\);/, 'a failed report is handed to the retry with its error');
  const clock = fakeClock(), tries = [];
  const retry = createReportRetry({schedule: clock.schedule, now: clock.now});
  retry.ok();
  const report = () => { tries.push(clock.now()); retry.failed(report, Object.assign(new Error('refused'), {status: 401})); };
  report();
  clock.run(30_000);
  assert.equal(tries.length, 1, 'a 401 is not tried again sooner');
});
