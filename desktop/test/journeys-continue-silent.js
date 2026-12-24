// The owner's run of 24 Dec 2026 (A331, 0.9.112, session 7cce9b2b, via coordinator 27), registered by journeys.test.js: a Background form the app's update closed kept 8 answers; three presses on
// Continue each answered ok:false after 8-10 s, the toast said only "Could not continue" and the row stayed as before, so the person would press forever. The hidden browser did not answer whether the
// form's page was open. Now the press wakes it once through the controller's health check and asks again; one still silent says why, and its row keeps "Browser not answering" until a press goes on.
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {registerSessionHandlers} from '../lib/session-handlers.js';
import {nextStep} from '../renderer/next-step.js';
import {markOf} from '../renderer/step-mark.js';

test('scenario: Continue on a form the update closed, while the hidden browser does not answer, says why on its row; once it answers, the form goes on and the mark goes', async t => {
  terminals._reset();
  t.after(() => terminals._reset());
  const handles = new Map(), url = 'https://jobs.example.test/auterion', id = 'closed1';
  const kept = {session: id, mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'app_closed', manualOverride: true};
  let answers = false, wakes = 0;
  const reopened = [];
  const heldParts = {
    store: {mayCarryOn: () => true, carries: async () => true, carryOn: async () => ({...kept, state: 'queued', manualOverride: false, reason: ''}), read: async () => kept},
    browser: () => ({sessionsWithPage: async () => { if (!answers) throw new Error('The owned browser could not verify its held tabs.'); return new Set(); }}),
    keeper: {has: () => true}, lastRun: () => null, first: () => {}, reopen: async item => { reopened.push(item.id); },
    health: async () => { wakes += 1; return 'missed'; },   // the wake is not taken: the browser stays silent
  };
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, appLog: () => {}, storage: {settings: () => ({}), saveSettings: () => {}}, getWindow: () => null,
    here: path.resolve(import.meta.dirname, '..'), DEMO: false, nativeImage: {createFromPath: () => ({})}, dialog: {showMessageBox: async () => ({response: 0})},
    background: () => ({heldParts, canQueue: async () => ({ok: true}), stopOne: async () => ({ok: true}), enqueue: async () => assert.fail('a kept form is never started anew')}),
    backgroundRun: async () => kept,
    review: {queueClose: () => {}, tabOpen: () => undefined, delivered: async () => false, tabOf: () => '', forget: () => {}, allStates: () => []}, pipeline: {}, server: {}, claudeConsent: async () => true});
  terminals.startForm({id, url, company: 'Example Robotics'});
  terminals.record(id).background = {...kept, kept: true};

  const refused = await handles.get('sessionFillAgain')({}, id);
  assert.deepEqual([refused.ok, refused.code, wakes], [false, 'browser-silent', 1], 'woken once, still silent');
  assert.match(refused.error, /browser did not answer.*Your answers are kept: press Continue again/, 'the toast says why and the one next step');
  const row = nextStep(terminals.record(id), {});
  assert.deepEqual([row, markOf(row).text], [['Continue', {silent: true}], 'Browser not answering'], 'the row keeps saying it after the toast is gone');

  answers = true;   // the browser answers again: the form's page is gone, so its kept answers go on in their own session
  const ok = await handles.get('sessionFillAgain')({}, id);
  assert.deepEqual([ok.ok, ok.how, reopened], [true, 'kept', [id]]);
  assert.notEqual(terminals.record(id).stuck, 'browser', 'the mark goes with the press that went on');
});
