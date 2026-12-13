/* global document, window */
// The question after Always on turned on, in the app's demo window, layer 2 (owner, 13 Dec 2026): Not now saves nothing, Confirm saves what was chosen, Apply for me still asks its own question first.
// Safety: a "Not now" at Apply for me's question leaves it off; the demo logs every blocked action and none may be an application.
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
    const page = await import('./pages/always-on-confirm.js');
    const dialog = document.getElementById('always-on-confirm-dialog'), question = document.getElementById('schedule-apply-dialog'), full = document.getElementById('auto-confirm-dialog');
    const ready = document.getElementById('aon-confirm-ready'), apply = document.getElementById('aon-confirm-apply'), email = document.getElementById('aon-confirm-email');
    const saved = async () => { const {schedule, readyToldAt, apply: mode, alwaysOnAsk} = (await window.pilot.state()).settings; return {ready: schedule.ready ?? null, apply: schedule.apply ?? null, search: schedule.search, told: !!readyToldAt, mode: mode.mode, asked: alwaysOnAsk ?? null}; };
    const press = value => dialog.querySelector(`button[value="${value}"]`).click();

    window.dispatchEvent(new window.Event('always-on-turned-on'));
    await new Promise(resolve => setTimeout(resolve, 2500));
    const byItself = dialog.open, first = await saved();

    let done = page.openAlwaysOnConfirm();
    await kit.until(() => dialog.open, 'the question');
    const start = {ready: ready.value, apply: apply.value, email: email.checked, text: dialog.innerText};
    ready.value = '0'; apply.value = '2';
    press('no'); await done;
    const declined = {...await saved(), question: question.open};

    done = page.openAlwaysOnConfirm();
    await kit.until(() => dialog.open, 'the question again');
    ready.value = '1'; apply.value = '2';
    press('yes');
    await kit.until(() => question.open, 'the question of Apply for me');
    const alone = !dialog.open, before = await saved();
    document.getElementById('schedule-apply-no').click();
    await done;
    const half = await saved();

    done = page.openAlwaysOnConfirm();
    await kit.until(() => dialog.open, 'the question a third time');
    const kept = ready.value;
    apply.value = '1';
    press('yes');
    await kit.until(() => question.open, 'the question of Apply for me again');
    document.getElementById('schedule-apply-yes').click();
    await kit.until(() => full.open, 'the confirmation of Full automation');
    const field = document.getElementById('auto-confirm-email');
    if (!document.getElementById('auto-confirm-channel').hidden) { field.value = 'person@example.com'; field.dispatchEvent(new window.Event('input', {bubbles: true})); }
    document.getElementById('auto-confirm-go').click();
    await done;
    return {byItself, first, start, declined, alone, before, half, kept, all: await saved(), severe: kit.severe('settings')};
  }});
});

test('the demo never shows it by itself', live, () => {
  assert.deepEqual([screen.result.byItself, screen.result.first.asked], [false, null]);
});

test('it opens with the current values, and Not now saves nothing', live, () => {
  const {start, declined, first} = screen.result;
  assert.deepEqual([start.ready, start.apply, start.email], ['2', '0', true]);
  assert.match(start.text, /on this computer while the app is open/);
  assert.deepEqual(declined, {...first, question: false});
});

test('Confirm saves Ready to send and counts as told; Apply for me stays off until its own question is answered', live, () => {
  const {alone, before: pending, half} = screen.result;
  assert.equal(alone, true, 'one dialog at a time');
  assert.deepEqual([pending.ready, pending.apply, pending.told], [1, null, true]);
  assert.deepEqual([half.ready, half.apply, half.mode, half.search], [1, null, 'check', 4]);
});

test('a yes to both questions of Apply for me saves the chosen time', live, () => {
  assert.deepEqual([screen.result.kept, screen.result.all.ready, screen.result.all.apply, screen.result.all.mode], ['1', 1, 1, 'auto']);
  assert.deepEqual(screen.result.severe, []);
});

test('no application was asked for', live, () => {
  assert.deepEqual(screen.log.filter(line => line.includes('a blocked action was called')), []);
});
