// A schedule stopped by the missing browser (renderer/pages/schedule-needs-browser.js): when its pop-up is due, and what Focus → Your move says until the browser is there.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {askDue, dayOf, moveOf, runsHere} from '../../../renderer/pages/schedule-browser.js';

const AT = '2026-12-13T08:00:00.000Z', MB = 1048576;
const READY = {setupDone: true, readyToldAt: AT}, BOTH = {...READY, schedule: {apply: 2}, apply: {mode: 'auto', chosenAt: AT, autoConfirmedAt: AT}};

test('only a schedule that is on, known to the person and run here is stopped by the missing browser', () => {
  assert.deepEqual(runsHere(READY), ['ready'], 'on by default');
  assert.deepEqual(runsHere(BOTH), ['ready', 'apply']);
  assert.deepEqual(runsHere({...READY, schedule: {ready: 0}}), []);
  assert.deepEqual(runsHere({setupDone: true}), [], 'its own notice comes first');
  assert.deepEqual(runsHere({...READY, setupDone: false}), [], 'never in setup');
  assert.deepEqual(runsHere({...BOTH, readyToldAt: '', apply: {mode: 'check'}}), [], 'Apply for me without Full automation never runs');
  assert.deepEqual(runsHere({...BOTH, cloudRuns: {entries: [{kind: 'ready', state: 'sent'}]}}), ['apply'], 'our servers have that run');
});

test('the pop-up is due once a day, while the browser is missing, also after a failed or cancelled download', () => {
  for (const step of ['none', 'failed', 'cancelled']) assert.equal(askDue(READY, {step}, '', '2026-12-13'), true, step);
  for (const step of ['checking', 'download', 'unpack', 'ready']) assert.equal(askDue(READY, {step}, '', '2026-12-13'), false, `${step}: "Got it" started it already, or it is there`);
  assert.equal(askDue(READY, null, '', '2026-12-13'), false, 'not known yet');
  assert.equal(askDue(READY, {step: 'none'}, '2026-12-13', '2026-12-13'), false);
  assert.equal(askDue(READY, {step: 'none'}, '2026-12-12', '2026-12-13'), true);
  assert.equal(dayOf(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(askDue({...READY, schedule: {ready: 0}}, {step: 'none'}, '', '2026-12-13'), false);
});

test('Your move names the schedule and offers the download, then shows its share, and goes when the browser is there', () => {
  assert.deepEqual(moveOf(BOTH, {step: 'none'}), {headline: "Ready to send can't prepare your applications", detail: "Needs Jobadabra's browser · About 200 MB, only once", action: 'start', button: 'Download'});
  assert.match(moveOf({...BOTH, schedule: {ready: 0, apply: 2}}, {step: 'none'}).headline, /^Apply for me can't send/);
  const going = moveOf(READY, {step: 'download', bytes: 86 * MB, total: 200 * MB, started: 1});
  assert.deepEqual([going.headline, going.detail, going.button], ["Getting Jobadabra's browser", '43% · 86 of 200 MB', 'Cancel']);
  assert.equal(moveOf(READY, {step: 'ready'}), null);
  assert.equal(moveOf(READY, null), null);
});
