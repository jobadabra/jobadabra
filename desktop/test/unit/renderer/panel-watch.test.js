// The panel circle (renderer/pages/panel-watch.js): the same panel closed 3 times in a minute on the same thing is one struggle with fixed words only; ordinary reading is silent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CIRCLE, PANELS, createPanelWatch} from '../../../renderer/pages/panel-watch.js';
import {BUTTONS, cleanProblem} from '../../../lib/problem-report.js';

function rig() {
  const told = [];
  let at = 1_000_000;
  return {told, closed: createPanelWatch({tell: fields => told.push(fields), now: () => at}), later: ms => { at += ms; }};
}

test('the planted circle: one application opened and closed 3 times in a minute is told once, with the panel and the number only', () => {
  const r = rig();
  for (let i = 0; i < 3; i += 1) { r.closed('ss-drawer-layer', 'Northwind · Data engineer'); r.later(10_000); }
  assert.deepEqual(r.told, [{signal: 'struggle', button: 'panel-session', code: 'circle', n: 3}]);
  assert.deepEqual(cleanProblem(r.told[0]), r.told[0], 'the reporter lets all of it out, unchanged');
  r.closed('ss-drawer-layer', 'Northwind · Data engineer');
  assert.equal(r.told.length, 1, 'the count starts again after a report');
});

test('the healthy path is silent: three different jobs, two closes, or three closes spread over more than a minute', () => {
  const r = rig();
  for (const job of ['A', 'B', 'C']) r.closed('job-drawer-layer', job);
  r.closed('review-drawer-layer', 'Q'); r.closed('review-drawer-layer', 'Q');
  for (let i = 0; i < 3; i += 1) { r.closed('notices-layer', 'Notifications'); r.later(CIRCLE.ms / 2 + 1); }
  r.closed('unknown-layer', 'x');
  assert.deepEqual(r.told, []);
});

test('every panel id is one the reporter knows; a failing tell never throws into the window', () => {
  for (const panel of Object.values(PANELS)) assert.ok(BUTTONS.includes(panel), panel);
  const closed = createPanelWatch({tell() { throw new Error('no bridge'); }});
  for (let i = 0; i < 3; i += 1) closed('job-drawer-layer', 'A');
});
