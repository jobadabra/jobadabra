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
    // 13 Dec 2026, seen in the owner's app: without Jobadabra's browser both rows said "On · Tomorrow 09:00" while every run was skipped. The test plays main's events; the demo downloads nothing.
    const {showBrowserProgress} = await import('./pages/browser-progress.js');
    const cell = kind => document.querySelector(`[data-schedule-state="${kind}"]`), mb = 1048576;
    showBrowserProgress({step: 'none'});
    const needs = [state('ready'), state('apply'), state('search')], severe = kit.severe('settings');
    showBrowserProgress({step: 'download', bytes: 86 * mb, total: 200 * mb, started: 1});
    const cancel = cell('ready').querySelector('button');
    showBrowserProgress({step: 'download', bytes: 120 * mb, total: 200 * mb, started: 1});
    const moving = {text: state('ready'), same: cell('ready').querySelector('button') === cancel};
    const {openReadyNotice} = await import('./pages/schedule-apply.js');
    const told = openReadyNotice();
    await kit.until(() => dialog.open, 'the notice with the browser missing');
    const names = dialog.innerText;
    document.getElementById('schedule-apply-yes').click();
    await told;
    showBrowserProgress({step: 'ready'});
    const browser = {needs, severe, moving, names, back: [state('ready'), state('apply')]};
    const next = state('ready');
    // Owner, 13 Dec 2026: "we should popup if this is a problem/blocking". The app's own pop-up, played with main's events; the demo downloads nothing.
    const {openNeedsBrowser} = await import('./pages/schedule-needs-browser.js');
    const pop = {}, other = document.getElementById('triage-dialog');
    localStorage.removeItem('jp.browser.asked');
    showBrowserProgress({step: 'download', bytes: mb, total: 200 * mb, started: 1});
    pop.going = await openNeedsBrowser();
    showBrowserProgress({step: 'cancelled'});
    other.showModal(); pop.over = await openNeedsBrowser(); other.close();
    pop.opened = await openNeedsBrowser();
    pop.words = dialog.innerText;
    pop.unanswered = localStorage.getItem('jp.browser.asked');   // 14 Dec 2026: an app that restarts now asks again
    document.getElementById('schedule-apply-no').click();
    await kit.until(() => !dialog.open, 'Not now to close it');
    await kit.until(() => localStorage.getItem('jp.browser.asked'), 'the answer to count as asked today');
    pop.again = await openNeedsBrowser();
    showBrowserProgress({step: 'none'});
    const move = document.getElementById('focus-browser');
    (await import('./pages/nav.js')).openView('focus');
    await kit.until(() => !move.hidden && move.querySelector('.focus-item'), 'the row in Your move', 15000);
    pop.row = move.innerText;
    showBrowserProgress({step: 'ready'});
    pop.gone = move.hidden && !move.children.length;
    showBrowserProgress({step: 'none'});
    localStorage.removeItem('jp.browser.asked');
    const second = await openNeedsBrowser();   // 14 Dec 2026, live check: the browser came while this was open, and it went on asking for the download
    showBrowserProgress({step: 'ready'});
    pop.closedItself = second && !dialog.open;
    return {pop, browser, start, asked, whileAsked, declined, both, half: {apply: half.schedule.apply ?? null, mode: half.apply.mode}, notice, untold, off: {ready: off.schedule.ready, told: !!off.readyToldAt, search: off.schedule.search}, next};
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
  assert.match(screen.result.notice, /its own tailored CV and cover letter[\s\S]*upload them to the employer's form[\s\S]*You check each form and press Submit/);
  assert.equal(screen.result.untold, null, 'picking a time is not knowing what it does');
  assert.deepEqual(screen.result.off, {ready: 0, told: true, search: 4});
  assert.match(screen.result.next, /This (Mac|PC), (\w+ )?09:00/);
});

test('without Jobadabra\'s browser both rows say so with its size and a Download, show its progress there, and say On again once it is here', live, () => {
  const {needs, severe, moving, names, back} = screen.result.browser;
  for (const row of needs.slice(0, 2)) assert.match(row, /^Needs Jobadabra's browser[\s\S]*About 200 MB, only once[\s\S]*Download$/);
  assert.doesNotMatch(needs[2], /browser/, 'Find jobs does not need it');
  assert.deepEqual(severe, []);
  assert.match(moving.text, /60% · 120 of 200 MB[\s\S]*Cancel/);
  assert.equal(moving.same, true, 'a press on Cancel lands while the share moves');
  assert.match(names, /This first downloads Jobadabra's browser: about 200 MB, only once\./);
  for (const row of back) assert.match(row, /^On[\s\S]*09:00/);
});

test('no application was asked for', live, () => {
  assert.deepEqual(screen.log.filter(line => line.includes('a blocked action was called')), []);
});

test('a schedule stopped by the missing browser asks in a pop-up, once a day and never over another dialog, and keeps a row in Your move until the browser is there', live, () => {
  const {pop} = screen.result;
  assert.equal(pop.unanswered, null, 'shown but not answered: a restart asks again');
  assert.deepEqual([pop.going, pop.over, pop.opened, pop.again, pop.gone], [false, false, true, false, true]);
  assert.equal(pop.closedItself, true, 'it closes by itself once the browser is there');
  assert.match(pop.words, /can't prepare your applications[\s\S]*about 200 MB, downloaded once[\s\S]*Not now[\s\S]*Download/);
  assert.match(pop.row, /can't prepare your applications[\s\S]*Download/);
});
