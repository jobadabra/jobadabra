/* global document, window */
// Settings → Automation after Always on is turned on on our servers (13 Dec 2026, seen in the staging app): Run mode, the choice and the card say the same; Run mode's "Always on" opens our servers' card.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

let seen;

before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({settings: {cloud: {repo: ''}, hostedSearch: {on: false}, cloudRunRefused: {kind: 'apply', code: 'credit', slot: 1}}, script: async kit => {
    const missed = await kit.until(() => [...document.querySelectorAll('#toasts .toast')].find(node => /did not run/.test(node.textContent))?.textContent, 'the app\'s own start to say which run was refused');
    document.getElementById('toasts').replaceChildren();
    await kit.go('settings');
    await kit.until(() => document.getElementById('hosted-turn-on'), 'the card of our servers');
    const {shared} = await import('./pages/shared.js'), {READ} = await import('./pages/always-on-state.js');
    await kit.until(() => shared.hosted && document.querySelector('[data-run-mode].is-active'), 'the first read, and Settings drawn from it');
    const press = mode => document.querySelector(`[data-run-mode="${mode}"]`).click();
    const see = () => ({mode: document.querySelector('[data-run-mode].is-active')?.dataset.runMode, text: document.getElementById('run-mode-text').textContent,
      picked: document.querySelector('#aon-choices [aria-checked="true"]')?.dataset.choice, oursShown: !document.getElementById('setting-hosted').hidden, line: document.getElementById('hosted-status').textContent});
    const state = more => { shared.hosted = {...shared.hosted, ...more}; window.dispatchEvent(new Event(READ)); };
    const out = {missed};
    (await import('./pages/always-on-choice.js')).pick('own');
    out.off = see();
    press('cloud');
    out.pressed = see();
    state({on: true, email: 'sam@example.com', schedule: {state: 'on', freq_hours: 0, next_run_at: null}});
    out.on = see();
    press('local');
    out.local = see();
    state({on: false});
    out.offAgain = see();
    // Schedules after the yes, when our servers would refuse the run, then when they take it; and the one message at the next start.
    const ready = () => document.querySelector('[data-schedule-state="ready"]').textContent;
    state({on: true});
    Object.assign(shared, {formsRefused: 'pro', formsCloud: false}); document.dispatchEvent(new Event('forms-cloud'));
    out.free = ready();
    Object.assign(shared, {formsRefused: '', formsCloud: true}); document.dispatchEvent(new Event('forms-cloud'));
    out.pro = ready();
    const {tellRefusedRun} = await import('./pages/cloud-consent.js'), toasts = () => [...document.querySelectorAll('#toasts .toast')].map(node => node.textContent).filter(text => /did not run/.test(text));
    tellRefusedRun({cloudRunRefused: {kind: 'ready', code: 'pro', slot: Date.now() + 60000}});
    out.early = toasts().length;
    tellRefusedRun({cloudRunRefused: {kind: 'ready', code: 'pro', slot: Date.now() - 60000}});
    out.told = toasts();
    // Turning off takes our servers a while: the button says so and cannot be pressed twice, then is itself again.
    const off = document.getElementById('hosted-turn-off'), waits = () => [off.hasAttribute('aria-busy'), off.disabled];
    off.click();
    out.turning = waits();
    // The demo says a copy is kept, so turning off asks first (pages/store-kept.js mayGo); the person says yes.
    (await kit.until(() => document.querySelector('dialog.consent-ask[open] button[value="yes"]'), 'the question about the copy')).click();
    await kit.until(() => !off.disabled, 'the turn-off to end');
    out.turned = waits();
    out.severe = kit.severe('settings');
    return out;
  }}).result;
});

const live = {skip: needsElectron.skip};

test('Run mode\'s "Always on" opens our servers\' card, not the GitHub one', live, () => {
  assert.deepEqual([seen.off.mode, seen.off.picked], ['local', 'own']);
  assert.deepEqual([seen.pressed.picked, seen.pressed.oursShown], ['ours', true]);
});

test('the app\'s start itself says that a run was refused while it was closed, with the reason', live, () => {
  assert.match(seen.missed, /Apply for me.*did not run while Jobadabra was closed/);
  assert.match(seen.missed, /no AI credit left/);
});

test('turned on: Run mode says so at once, and "While app is open" turns nothing off by itself', live, () => {
  assert.equal(seen.on.mode, 'cloud');
  assert.match(seen.on.text, /Our servers/);
  assert.deepEqual([seen.local.mode, seen.local.oursShown], ['cloud', true]);
  assert.equal(seen.offAgain.mode, 'local');
  assert.deepEqual(seen.severe, []);
});

test('a schedule our servers would refuse never promises them, and says why; a run refused at quit is told once its time passed', live, () => {
  assert.match(seen.free, /while open/);
  assert.match(seen.free, /only with Pro/);
  assert.match(seen.pro, /Our servers/);
  assert.equal(seen.early, 0);
  assert.equal(seen.told.length, 1);
  assert.match(seen.told[0], /“Ready to send” did not run while Jobadabra was closed.*only with Pro/);
});

test('"Only when I ask": the card names the choice and no next search', live, () => {
  assert.equal(seen.on.line, 'No scheduled searches: you chose “Only when I ask”.');
});

test('"Turn off and delete" shows that it works, until it has ended', needsElectron, () => {
  assert.deepEqual(seen.turning, [true, true]);
  assert.deepEqual(seen.turned, [false, false]);
});
