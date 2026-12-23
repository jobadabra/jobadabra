/* global document */
// Guard: privacy — the report window of a place opens already set, says what goes with it and never offers the Profile; a press answers with "Report sent" (owner, 21 Dec 2026:
// "it should not be up-to-the user to select things or include screenshots"). Layer 2: the app's demo window with one fictional application that ended; in demo mode nothing is sent.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString();
const ENDED = {id: 'ended', kind: 'form', url: 'https://jobs.report.example/ended', title: 'Platform Engineer', company: 'Fernweh Labs', status: 'done', stuck: 'no-form', stuckAt: NOW, startedAt: NOW,
  note: 'Nothing was filled or sent.', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'no_form', readyAt: 0, dueAt: 0, manualOverride: true}};   // words-ok: our own hand-off reason id
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({picture: 'report-window', files: {'sessions.json': [ENDED]}, timeout: 180000, script: async kit => {
    const $ = id => document.getElementById(id), dialog = () => $('report-dialog');
    const window_ = () => ({title: $('report-title').textContent, chips: [...$('report-chips').children].map(one => one.textContent), sent: $('report-sent').textContent, preview: $('report-preview').textContent});
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=needs]').click();
    const link = await kit.until(() => document.querySelector('#ap-needs-sections .ss-row-report'), 'the row\'s "Something wrong?"');
    const linkText = link.ariaLabel;   // a flag icon since 23 Dec 2026 (row-actions.js)
    link.click();
    await kit.until(() => dialog().open, 'the window from the row');
    const row = window_();
    $('report-chips').children[0].click();
    $('report-send').click();
    $('report-chips').children[1].click();   // a reason pressed while it is being sent must not turn Send back on
    const sendHeld = $('report-send').disabled;
    await kit.until(() => !dialog().open, 'the window closing after Send');
    await kit.until(() => document.body.textContent.includes('Report sent'), 'the toast');
    $('ss-tell').click();
    await kit.until(() => dialog().open, 'the window from the drawer\'s flag');
    const flag = {title: $('report-title').textContent, pressed: [...$('report-chips').children].filter(one => one.getAttribute('aria-pressed') === 'true').length};
    return {linkText, row, sendHeld, flag, severe: kit.severe('report')};
  }});
});

test('"Something wrong?" and the drawer\'s flag open the application report, set and with nothing to attach', live, () => {
  const {linkText, row, sendHeld, flag, severe} = screen.result;
  assert.equal(sendHeld, true, 'one report per window: Send stays off while it is being sent');
  assert.equal(linkText, 'Something wrong?');
  assert.equal(row.title, 'Report this application');
  assert.deepEqual(row.chips, ['It is stuck', 'Wrong answer filled', "I don't know what to do next", 'It says sent, but it was not']);
  assert.match(row.sent, /Never your CV file or your whole Profile/);
  assert.match(row.preview, /Fernweh Labs/);
  assert.deepEqual(flag, {title: 'Report this application', pressed: 0}, 'a new window starts with no reason picked');
  assert.deepEqual(severe, []);
});
