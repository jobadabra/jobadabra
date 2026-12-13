/* global document, window */
// The question after the first search that found jobs, in the app's demo window, layer 2 (owner, 13 Dec 2026: "Ask after first search (Recommended)"; the picture approved 14 Dec): one e-mail field, one button, Not now.
// Safety: nothing is turned on before the press; the demo answers the turn-on call itself and reaches no site.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({env: {JOBADABRA_DEMO_MOMENT: 'first'}, timeout: 180000, script: async kit => {
    let turnedOn = 0;
    window.addEventListener('always-on-turned-on', () => { turnedOn += 1; });
    const dialog = document.getElementById('hosted-moment-dialog'), go = document.getElementById('hosted-moment-go');
    await kit.until(() => dialog.open, 'the question to open by itself');
    const field = document.getElementById('hosted-moment-email'), type = value => { field.value = value; field.dispatchEvent(new window.Event('input')); };
    const first = {words: dialog.innerText, address: field.value, button: go.disabled, severe: kit.severe('focus')};
    type('not an address');
    const wrong = go.disabled;
    type('alex@example.com');
    const right = go.disabled, before = turnedOn;
    go.click();
    await kit.until(() => !dialog.open, 'the question to close after the press');
    await kit.until(() => turnedOn, 'the rest of the app to hear that Always on is on');
    return {first, wrong, right, before, turnedOn, again: await window.pilot.hostedMoment()};
  }});
});

test('the question opens by itself with the known address, what the plan gives and both answers', live, () => {
  const {first} = screen.result;
  assert.match(first.words, /Get new jobs every day, even when your (Mac|PC|computer) is off[\s\S]*Your first search found \d+ jobs\.[\s\S]*Where should we send them\?[\s\S]*Free plan: one search a day[\s\S]*Not now[\s\S]*Turn on Always on/);
  assert.equal(first.address, 'alex@example.com');
  assert.equal(first.button, false);
  assert.deepEqual(first.severe, []);
});

test('only a real address can be sent; one press turns it on, once, and it is not asked again', live, () => {
  const {wrong, right, before, turnedOn, again} = screen.result;
  assert.deepEqual([wrong, right, before, turnedOn, again], [true, false, 0, 1, null]);
});
