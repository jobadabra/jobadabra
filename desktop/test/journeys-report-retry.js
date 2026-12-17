// The owner's restart of 17 Dec 2026 (coordinator 27), registered by journeys.test.js: the app quit at 04:52:43 and started at 04:52:59 while Chrome stayed open; the extension's
// tab report found no app and waited for its 30 s alarm, so a session drawer said "Checking Chrome…" until 04:53:23. Now the report is tried again every 3 s
// (extension/report-retry.js) and the drawer leaves "Checking" within seconds of the window (renderer/session-state.js checkingTabs).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RETRY_MS, createReportRetry} from '../../extension/report-retry.js';
import {checkingTabs} from '../renderer/session-state.js';

test('scenario: the app restarts with Chrome open; Chrome is heard within one retry and the drawer leaves "Checking Chrome…"', () => {
  const at = text => Date.parse(`2026-12-17T${text}Z`);
  let now = at('04:52:40'), appUp = true, heardAt = null;
  const timers = [];
  const retry = createReportRetry({schedule: (fn, ms) => timers.push({when: now + ms, fn}), now: () => now});
  const report = () => { if (appUp) { retry.ok(); heardAt ??= now > at('04:52:59') ? now : null; } else retry.failed(report); };
  report();                                   // the last report before the quit
  appUp = false; now = at('04:52:45'); report();   // the next one finds the app gone
  const run = until => { for (;;) { timers.sort((a, b) => a.when - b.when); const next = timers[0]; if (!next || next.when > until) { now = until; return; } timers.shift(); now = next.when; next.fn(); } };
  run(at('04:52:59'));
  appUp = true;                               // the app is back
  run(at('04:53:20'));
  assert.ok(heardAt && heardAt - at('04:52:59') <= RETRY_MS, `heard ${heardAt ? (heardAt - at('04:52:59')) / 1000 : 'never'} s after the start, not at 04:53:23`);
  const session = {id: 'g1', kind: 'form', status: 'input', startedAt: '2026-12-16T10:00:00.000Z'}, windowAt = at('04:53:00.4');
  assert.equal(checkingTabs(session, null, heardAt - windowAt - 1, heardAt), true, 'before the report: checking');
  assert.equal(checkingTabs(session, {known: true, ids: [], unsure: []}, heardAt - windowAt, heardAt), false, 'once Chrome answered: the drawer draws');
});
