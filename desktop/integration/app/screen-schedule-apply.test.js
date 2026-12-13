/* global document, window */
// Settings → Schedules in the app's demo window, layer 2: the Ready to send and Apply for me rows (owner, 13 Dec 2026), the question before Apply for me turns on, and the one-time notice.
// Safety: a "Not now" at either question leaves Apply for me off; the demo logs every blocked action and none may be an application.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({settings: {schedule: {search: 4, mail: 3}, apply: {mode: 'check', chosenAt: '2026-01-01T00:00:00.000Z'}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    const {openSetting} = await import('./pages/settings.js');
    openSetting('schedule');
    const row = kind => document.querySelector(`[data-schedule="${kind}"]`), state = kind => kit.text(`[data-schedule-state="${kind}"]`);
    const saved = async () => (await window.pilot.state()).settings;
    const choose = (kind, value) => { row(kind).value = value; row(kind).dispatchEvent(new window.Event('change')); };
    const dialog = document.getElementById('schedule-apply-dialog'), full = document.getElementById('auto-confirm-dialog');
    await kit.until(() => row('ready').value === '2' && /On/.test(state('ready')), 'the saved schedule to be drawn');
    const start = {ready: row('ready').value, apply: row('apply').value, applyState: state('apply'), severe: kit.severe('settings')};

    choose('apply', '2');
    await kit.until(() => dialog.open, 'the question before Apply for me');
    const asked = dialog.innerText, whileAsked = (await saved()).schedule.apply ?? null;
    document.getElementById('schedule-apply-no').click();
    await kit.until(() => row('apply').value === '0', 'the row to go back after Not now');
    const declined = (await saved()).schedule.apply ?? null;

    choose('apply', '2');
    await kit.until(() => dialog.open, 'the question again');
    document.getElementById('schedule-apply-yes').click();
    await kit.until(() => full.open, 'Full automation to ask its own confirmation');
    document.getElementById('auto-confirm-cancel').click();
    await kit.until(() => row('apply').value === '0', 'the row to go back after Full automation was declined');
    const half = await saved();

    choose('apply', '1');
    await kit.until(() => dialog.open, 'the question a third time');
    (await import('./pages/connections.js')).showSchedule();   // Settings finishes loading behind the question and draws the saved rows again (pages/profile.js loadSettings)
    document.getElementById('schedule-apply-yes').click();
    await kit.until(() => full.open, 'Full automation to ask again');
    const email = document.getElementById('auto-confirm-email');
    if (!document.getElementById('auto-confirm-channel').hidden) { email.value = 'person@example.com'; email.dispatchEvent(new window.Event('input', {bubbles: true})); }
    document.getElementById('auto-confirm-go').click();
    await kit.until(async () => (await saved()).apply.autoConfirmedAt && (await saved()).schedule.apply !== undefined, 'both answers to be saved');
    await kit.until(() => !full.open, 'the confirmation to close');
    const both = {apply: (await saved()).schedule.apply, mode: (await saved()).apply.mode, row: row('apply').value};

    choose('ready', '1');   // never told: the notice's words come before any time is saved
    await kit.until(() => dialog.open, 'the notice');
    const notice = dialog.innerText, untold = (await saved()).readyToldAt || null;
    document.getElementById('schedule-apply-no').click();
    await kit.until(async () => (await saved()).readyToldAt, 'the answer to be saved');
    await kit.until(() => row('ready').value === '0', 'the row to show off');
    const off = await saved();
    choose('ready', '1');
    await kit.until(async () => (await saved()).schedule.ready === 1, 'the new time to be saved');
    await kit.until(() => /\d\d:\d\d/.test(state('ready')), 'the next run beside the row');
    return {start, asked, whileAsked, declined, both, half: {apply: half.schedule.apply ?? null, mode: half.apply.mode}, notice, untold, off: {ready: off.schedule.ready, told: !!off.readyToldAt, search: off.schedule.search}, next: state('ready')};
  }});
});

test('Ready to send starts on, twice a day, and Apply for me starts off', live, () => {
  assert.deepEqual([screen.result.start.ready, screen.result.start.apply, screen.result.start.applyState], ['2', '0', 'Off']);
  assert.deepEqual(screen.result.start.severe, []);
});

test('Apply for me turns on only after its question and Full automation\'s own confirmation: a Not now at either saves nothing', live, () => {
  assert.match(screen.result.asked, /without asking you each time[\s\S]*at most 3 a run and 2 runs a day, never LinkedIn/);
  assert.deepEqual([screen.result.whileAsked, screen.result.declined], [null, null]);
  assert.deepEqual(screen.result.half, {apply: null, mode: 'check'});
});

// Seen in the practice app (13 Dec 2026): Settings finished loading while the question was open and redrew the rows, so the saved "off" was read back and saved again.
test('a yes to both questions saves the time the person chose', live, () => {
  assert.deepEqual(screen.result.both, {apply: 1, mode: 'auto', row: '1'});
});

test('the notice says who presses Submit, and "Turn off" switches Ready to send off and nothing else', live, () => {
  assert.match(screen.result.notice, /upload your CV[\s\S]*You check each form and press Submit/);
  assert.equal(screen.result.untold, null, 'picking a time is not knowing what it does');
  assert.deepEqual(screen.result.off, {ready: 0, told: true, search: 4});
  assert.match(screen.result.next, /while open · \w+ 09:00/);
});

test('no application was asked for', live, () => {
  assert.deepEqual(screen.log.filter(line => line.includes('a blocked action was called')), []);
});
