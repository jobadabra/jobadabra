/* global document */
// An install that already has Always on is asked about sending applications to our servers, at the next start after our servers open for it, layer 2 (demo window).
// Why (23 Dec 2026): server runs opened for one install whose Always on was on long before; "turn it off and on" is no answer for a person. Demo answers the calls itself and reaches no site.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let asked, closed;
const start = (open, script) => probeWindow({settings: {hostedSearch: {on: true, email: 'sam@example.com'}}, env: {JOBADABRA_DEMO_CLOUD: open}, timeout: 180000, script}).result;

before(() => {
  if (needsElectron.skip) return;
  asked = start('ask', async kit => {
    const dialog = document.getElementById('aon-protect-dialog');
    await kit.until(() => dialog.open, 'the question to open by itself');
    return {words: dialog.innerText, buttons: [...dialog.querySelectorAll('button')].filter(button => button.offsetParent).map(button => button.textContent.trim()), severe: kit.severe('focus')};
  });
  closed = start('', async kit => {
    await kit.go('settings');
    await kit.until(() => document.getElementById('hosted-turn-on'), 'the card of our servers');
    await new Promise(resolve => setTimeout(resolve, 7000));   // past the pop-up slot's 5 s window, so a question would have opened
    return {open: document.getElementById('aon-protect-dialog').open, row: !document.getElementById('hosted-consent').hidden};
  });
});

test('with Always on already on and our servers open for this install, the question opens by itself at start, with a yes and a no', live, () => {
  assert.match(asked.words, /server/i);
  assert.equal(asked.buttons.length >= 2, true, String(asked.buttons));
  assert.deepEqual(asked.severe, []);
});

test('while our servers are closed for this install, nothing is asked and the card says nothing of it', live, () => {
  assert.deepEqual(closed, {open: false, row: false});
});
