// Always on in the setup wizard (renderer/pages/wizard-always-on.js): the switch ON with the CV's address, and the one yes at Finish.
// Owner, 15 Dec 2026: "we should have this setting in the wizard, being on/enabled by default" · "the user should be aware we're activating this" · e-mail asked "on the wizard".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});   // the pages it imports read the app at load; every call answers nothing here
const doc = globalThis.document;
const told = [];
globalThis.window.dispatchEvent = event => { told.push(event.type); return true; };   // the Settings card and Always on's one follow-up listen for these
const {buildRow, finishAlwaysOn} = await import('../../../renderer/pages/wizard-always-on.js');

function bar() {
  doc.body.replaceChildren();
  const finish = doc.createElement('div'); finish.id = 'setup-finish';
  const ready = doc.createElement('div'); ready.id = 'setup-ready';
  const go = doc.createElement('button'); go.id = 'finish';
  finish.append(ready, go); doc.body.append(finish);
  return finish;
}
const OPEN = {available: true, on: false, canGetKey: true};

test('a fresh install sees Always on ON, with the address the CV gave, editable', async () => {
  const finish = bar();
  await buildRow(finish, {pilot: {hostedState: async () => OPEN, emailConsentView: async () => ({address: 'alex@example.com'})}});
  assert.equal(doc.getElementById('setup-always-on-on').checked, true);
  assert.equal(doc.getElementById('setup-always-on-email').value, 'alex@example.com');
  assert.ok(doc.getElementById('setup-options').children.includes(doc.getElementById('setup-ready')), 'beside Ready to send, before the finish button');
});

test('no row where our servers cannot run it, or when it is on already', async () => {
  for (const state of [{...OPEN, available: false}, {...OPEN, on: true}, {...OPEN, canGetKey: false, canRun: false}]) {
    const finish = bar();
    await buildRow(finish, {pilot: {hostedState: async () => state, emailConsentView: async () => ({address: 'a@b.co'})}});
    assert.equal(doc.getElementById('setup-always-on'), null, JSON.stringify(state));
  }
});

// A pilot that records what Finish asked the main process for.
const recorder = () => {
  const calls = [];
  return {calls, pilot: {hostedMomentShown: async name => { calls.push(`shown ${name}`); }, hostedOff: async () => { calls.push('off'); }}};
};

test('Finish with the switch on and an address: the data question opens once, and only its yes turns it on', async () => {
  const {calls, pilot} = recorder(), asked = [];
  const said = await finishAlwaysOn({pilot, picked: true, typedEmail: ' alex@example.com ', turnOn: async given => { asked.push(given); return {ok: true}; }, say: () => {}});
  assert.equal(said, 'on');
  assert.deepEqual(asked, [{email: 'alex@example.com'}], 'the address on the row, through the one consent path (cloud-consent-ask.js)');
  assert.deepEqual(calls, ['shown update'], 'the wizard asked: no update pop-up later');
  assert.deepEqual(told, ['hosted-changed', 'always-on-turned-on'], 'the card redraws and the one follow-up question comes, as from any other Turn on');
});

test('no address: Always on waits, nothing starts, and it is not a no', async () => {
  const {calls, pilot} = recorder();
  let turned = 0;
  for (const typedEmail of ['', '   ', 'not-an-address']) assert.equal(await finishAlwaysOn({pilot, picked: true, typedEmail, turnOn: async () => { turned++; return {ok: true}; }}), 'no-address');
  assert.equal(turned, 0, 'nothing started');
  assert.ok(!calls.includes('off'), 'not marked as a no: the first-search moment can still ask with its field');
});

test('the switch turned off, or Cancel on the data question, is an explicit no: never asked again', async () => {
  const off = recorder();
  assert.equal(await finishAlwaysOn({pilot: off.pilot, picked: false, typedEmail: 'a@b.co', turnOn: async () => assert.fail('nothing to ask')}), 'off');
  assert.deepEqual(off.calls, ['shown update', 'off']);
  const cancel = recorder();
  assert.equal(await finishAlwaysOn({pilot: cancel.pilot, picked: true, typedEmail: 'a@b.co', turnOn: async () => ({ok: false, cancelled: true})}), 'off');
  assert.deepEqual(cancel.calls, ['shown update', 'off']);
});

test('the row was never offered: Finish asks nothing, and the install still never gets the pop-up meant for installs set up before the wizard', async () => {
  const {calls, pilot} = recorder();
  assert.equal(await finishAlwaysOn({pilot, picked: null, turnOn: async () => assert.fail('nothing to ask')}), 'off');
  assert.deepEqual(calls, ['shown update']);
});

test('a turn-on that fails after the yes says so, and is not taken for a no', async () => {
  const {calls, pilot} = recorder(), said = [];
  const result = await finishAlwaysOn({pilot, picked: true, typedEmail: 'a@b.co', turnOn: async () => ({ok: false, error: 'Our servers did not answer.'}), say: (...words) => said.push(words)});
  assert.equal(result, 'failed');
  assert.deepEqual(said.map(([, body, , tone]) => [body, tone]), [['Our servers did not answer.', 'warn']]);
  assert.ok(!calls.includes('off'), 'not marked as a no: the first search that finds jobs offers it again');
});

// Owner, 15 Dec 2026: "This auto enablement of Always on should be very smooth … The user shouldn't feel as more information to process or big extra step."
test('the press on "Go to my jobs" is the yes: the line beside it says so while the switch is on, and no second dialog opens', async () => {
  const finish = bar();
  await buildRow(finish, {pilot: {hostedState: async () => OPEN, emailConsentView: async () => ({address: 'alex@example.com'})}});
  const agree = doc.getElementById('setup-always-on-agree'), toggle = doc.getElementById('setup-always-on-on');
  assert.equal(agree.hidden, false);
  toggle.checked = false; toggle.dispatch('change');
  assert.equal(agree.hidden, true, 'switched off: nothing to agree to');
  const asked = [];
  const app = {hostedOn: async given => { asked.push(given); return asked.length === 1 ? {ok: false, needsConsent: 3} : {ok: true}; }};
  const {calls, pilot} = recorder(), before = globalThis.window.pilot;
  globalThis.window.pilot = {...before, ...app, notifyState: async () => null};
  try {
    assert.equal(await finishAlwaysOn({pilot, picked: true, typedEmail: 'alex@example.com'}), 'on');
  } finally { globalThis.window.pilot = before; }
  assert.deepEqual(asked, [{email: 'alex@example.com'}, {email: 'alex@example.com', agreed: 3}], 'the consent version answered by the press itself (cloud-consent-ask.js), the address with it');
  assert.deepEqual(calls, ['shown update']);
});
